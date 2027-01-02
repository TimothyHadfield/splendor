/* The Expert's program: splendor-puffer's own rules and search (env/splendor.h of the pinned commit, MIT, see NOTICE)
   with its network written out here in C, built as one WebAssembly file without any library beside it.
   Built by .github/workflows/expert-build.yml; js/expert.js talks to it. The network follows policy_exit_big.py, the
   search loop neural_puct.py (NeuralPUCTAgent.select_actions). net_dims.h comes from tests/expert-net.py.

   Everything it knows about a game is the 354 bytes of `state_ptr`, filled from one seat's view (js/expert.js). */
#include "splendor.h"
#include "net_dims.h" /* NH hidden, ND card, NN noble, NHEAD, NATT, NRES, NW weights in all */

#define EXPORT(name) __attribute__((export_name(#name))) name
#define CARDS_IN 15
#define GLOBAL_IN (6 + 13 + 14 + 18 + 12 + 76 + 5 + 3 * ND + 2 * NN)
#define MAX_TRIES 1024

static float W[NW];
static int8_t IN[354], TABLE[90 * 8 + 10 * 6];
static float OBS[SPLENDOR_OBS_DIM], P[SPLENDOR_NUM_ACTIONS], V;
static Splendor ENV;
static SplendorMctsNode NODES[MAX_TRIES + 1];
static SplendorPuctLane LANE;

/* ---- the network. Every matrix is stored input by input, so a zero input costs nothing. */
static const float* at; /* the next weights, in the order tests/expert-net.py wrote them */

static void linear(const float* x, int n, int m, float* restrict out) { /* out = W x + b */
    const float* w = at;
    const float* b = at + (size_t)n * m;
    at = b + m;
    for (int j = 0; j < m; j++) out[j] = b[j];
    int k[4], c = 0;
    for (int i = 0; i <= n; i++) {
        if (i < n && x[i] != 0.0f) k[c++] = i;
        if (c == 4) {
            const float *w0 = w + (size_t)k[0] * m, *w1 = w + (size_t)k[1] * m, *w2 = w + (size_t)k[2] * m, *w3 = w + (size_t)k[3] * m;
            const float a0 = x[k[0]], a1 = x[k[1]], a2 = x[k[2]], a3 = x[k[3]];
            for (int j = 0; j < m; j++) out[j] += a0 * w0[j] + a1 * w1[j] + a2 * w2[j] + a3 * w3[j];
            c = 0;
        } else if (i == n) {
            for (int q = 0; q < c; q++) {
                const float a = x[k[q]], *wq = w + (size_t)k[q] * m;
                for (int j = 0; j < m; j++) out[j] += a * wq[j];
            }
        }
    }
}
static void norm(float* x, int n) { /* LayerNorm */
    const float* g = at;
    const float* b = at + n;
    at = b + n;
    double s = 0, q = 0;
    for (int i = 0; i < n; i++) s += x[i];
    s /= n;
    for (int i = 0; i < n; i++) q += (x[i] - s) * (x[i] - s);
    const float mean = (float)s, inv = 1.0f / sqrtf((float)(q / n) + 1e-5f);
    for (int i = 0; i < n; i++) x[i] = (x[i] - mean) * inv * g[i] + b[i];
}
static void gelu(float* x, int n) {
    for (int i = 0; i < n; i++) x[i] = 0.5f * x[i] * (1.0f + erff(x[i] * 0.70710678118654752f));
}
static void softmax(float* x, int n) {
    float top = x[0], sum = 0;
    for (int i = 1; i < n; i++) if (x[i] > top) top = x[i];
    for (int i = 0; i < n; i++) sum += x[i] = expf(x[i] - top);
    for (int i = 0; i < n; i++) x[i] /= sum;
}
static float pos(float x) { return x > 0 ? x : 0; }

static void attention(float e[CARDS_IN][ND], const int* here) {
    enum { HD = ND / NHEAD };
    static float qkv[CARDS_IN][3 * ND], h[2 * ND], ctx[ND], out[ND];
    const float *w = at, *after = at;
    for (int i = 0; i < CARDS_IN; i++) {
        if (!here[i]) continue;
        at = w;
        memcpy(h, e[i], sizeof(float) * ND);
        norm(h, ND);
        linear(h, ND, 3 * ND, qkv[i]);
        after = at;
    }
    const float scale = 1.0f / sqrtf((float)HD);
    for (int i = 0; i < CARDS_IN; i++) {
        if (!here[i]) continue;
        memset(ctx, 0, sizeof ctx);
        for (int t = 0; t < NHEAD; t++) {
            float s[CARDS_IN];
            int id[CARDS_IN], n = 0;
            for (int j = 0; j < CARDS_IN; j++) {
                if (!here[j]) continue;
                float dot = 0;
                for (int c = 0; c < HD; c++) dot += qkv[i][t * HD + c] * qkv[j][ND + t * HD + c];
                s[n] = dot * scale;
                id[n++] = j;
            }
            softmax(s, n);
            for (int j = 0; j < n; j++)
                for (int c = 0; c < HD; c++) ctx[t * HD + c] += s[j] * qkv[id[j]][2 * ND + t * HD + c];
        }
        at = after;
        linear(ctx, ND, ND, out);
        for (int c = 0; c < ND; c++) e[i][c] += out[c];
        memcpy(ctx, e[i], sizeof ctx);
        norm(ctx, ND);
        linear(ctx, ND, 2 * ND, h);
        gelu(h, 2 * ND);
        linear(h, 2 * ND, ND, out);
        for (int c = 0; c < ND; c++) e[i][c] += out[c];
        w = at;
    }
    at = w;
}

static void net(const float* o) { /* OBS -> P, V */
    const float *bank = o, *self = o + 168, *opp = o + 217, *legal = o + 261;
    static float e[CARDS_IN][ND], ne[3][NN], x[GLOBAL_IN], g[NH], h[NH], t[NH], logit[76];
    int here[CARDS_IN], count = 0, nhere[3], ncount = 0;
    float need[3][5], want[5] = {0}, demand[5] = {0}, near = 0;
    at = W;

    for (int n = 0; n < 3; n++) {
        const float* q = o + 150 + 6 * n;
        nhere[n] = q[0] > 0.5f;
        ncount += nhere[n];
        for (int c = 0; c < 5; c++) {
            need[n][c] = pos(q[1 + c] * 4.0f - self[6 + c] * 7.0f) / 4.0f;
            if (nhere[n]) want[c] += need[n][c];
        }
    }
    const float *w = at, *after = at;
    for (int i = 0; i < CARDS_IN; i++) {
        const float* q = i < 12 ? o + 6 + 12 * i : o + 181 + 12 * (i - 12);
        here[i] = q[0] > 0.5f;
        memset(e[i], 0, sizeof e[i]);
        if (!here[i]) continue;
        count++;
        float f[31] = {0}, sum = 0, osum = 0, syn = 0;
        memcpy(f, q, 12 * sizeof(float));
        for (int c = 0; c < 5; c++) {
            const float cost = q[7 + c] * 7.0f, net_cost = pos(cost - self[6 + c] * 7.0f), miss = pos(net_cost - self[c] * 4.0f);
            f[12 + c] = net_cost / 7.0f;
            f[17 + c] = miss / 7.0f;
            sum += miss;
            osum += pos(pos(cost - opp[6 + c] * 7.0f) - opp[c] * 4.0f);
            syn += q[1 + c] * want[c];
        }
        const float gold = pos(sum - self[5] * 5.0f), ogold = i < 12 ? pos(osum - opp[5] * 5.0f) : 0;
        f[22] = gold / 7.0f;
        f[23] = gold <= 1e-4f;
        f[24] = ogold / 7.0f;
        f[25] = i < 12 && ogold <= 1e-4f;
        f[26] = syn;
        f[27 + (i < 12 ? i / 4 : 3)] = 1;
        if (gold <= 4.0f) {
            near += 1;
            for (int c = 0; c < 5; c++) demand[c] += f[17 + c] * 7.0f;
        }
        static float y[ND];
        at = w;
        linear(f, 31, ND, y); norm(y, ND); gelu(y, ND);
        linear(y, ND, ND, e[i]); norm(e[i], ND); gelu(e[i], ND);
        after = at;
    }
    if (!count) after = w + (31 + 1) * ND + 2 * ND + (ND + 1) * ND + 2 * ND;
    at = after;
    for (int b = 0; b < NATT; b++) {
        if (count) attention(e, here);
        else at += 2 * ND + (ND + 1) * 3 * ND + (ND + 1) * ND + 2 * ND + (ND + 1) * 2 * ND + (2 * ND + 1) * ND;
    }

    int k = 0;
    memset(x, 0, sizeof x);
    for (int i = 0; i < 6; i++) x[k++] = bank[i];
    for (int i = 0; i < 13; i++) x[k++] = self[i];
    for (int i = 0; i < 14 + 18 + 12 + 76; i++) x[k++] = opp[i];
    for (int c = 0; c < 5; c++) x[k++] = demand[c] / ((near > 1 ? near : 1) * 4.0f);
    float *mean = x + k, *max = mean + ND, *pool = max + ND, *nmean = pool + ND, *nmax = nmean + NN;
    { /* the cards together: average, highest, and weighted by one more look */
        float s[CARDS_IN];
        int id[CARDS_IN], n = 0;
        w = at;
        for (int c = 0; c < ND; c++) max[c] = count ? -1e4f : 0;
        for (int i = 0; i < CARDS_IN; i++) {
            if (!here[i]) continue;
            at = w;
            linear(e[i], ND, 1, &s[n]);
            id[n++] = i;
            for (int c = 0; c < ND; c++) { mean[c] += e[i][c] / count; if (e[i][c] > max[c]) max[c] = e[i][c]; }
        }
        at = w + ND + 1;
        if (n) softmax(s, n);
        for (int j = 0; j < n; j++) for (int c = 0; c < ND; c++) pool[c] += s[j] * e[id[j]][c];
    }
    w = at;
    for (int c = 0; c < NN; c++) nmax[c] = ncount ? -1e4f : 0;
    for (int n = 0; n < 3; n++) {
        memset(ne[n], 0, sizeof ne[n]);
        if (!nhere[n]) continue;
        float f[11];
        memcpy(f, o + 150 + 6 * n, 6 * sizeof(float));
        memcpy(f + 6, need[n], 5 * sizeof(float));
        at = w;
        linear(f, 11, NN, ne[n]); norm(ne[n], NN); gelu(ne[n], NN);
        for (int c = 0; c < NN; c++) { nmean[c] += ne[n][c] / ncount; if (ne[n][c] > nmax[c]) nmax[c] = ne[n][c]; }
    }
    at = w + (11 + 1) * NN + 2 * NN;

    linear(x, GLOBAL_IN, NH, g); norm(g, NH); gelu(g, NH);
    for (int b = 0; b < NRES; b++) {
        memcpy(h, g, sizeof h);
        norm(h, NH); linear(h, NH, NH, t); gelu(t, NH); linear(t, NH, NH, h);
        for (int i = 0; i < NH; i++) g[i] += h[i];
    }
    norm(g, NH);

    float gem[5], tail[10], to[ND > NN ? ND : NN], c1[ND > NN ? ND : NN];
    linear(g, NH, 5, gem);
    linear(g, NH, 30, logit);
    for (int a = 0; a < 10; a++) for (int c = 0; c < 3; c++) logit[a] += gem[SPLENDOR_TRIPLES[a][c]];
    for (int a = 0; a < 10; a++) for (int c = 0; c < 2; c++) logit[10 + a] += gem[SPLENDOR_PAIRS[a][c]];
    for (int c = 0; c < 5; c++) { logit[20 + c] += gem[c]; logit[25 + c] += 2 * gem[c]; }
    linear(g, NH, 10, tail);
    for (int c = 0; c < 5; c++) tail[3 + c] -= gem[c];
    for (int i = 0; i < 10; i++) logit[57 + i] = tail[i];
    for (int part = 0; part < 2; part++) { /* buy 30..44, reserve 45..56 */
        linear(g, NH, ND, to);
        w = at;
        for (int i = 0; i < (part ? 12 : 15); i++) {
            for (int c = 0; c < ND; c++) c1[c] = e[i][c] + to[c];
            gelu(c1, ND);
            at = w;
            linear(c1, ND, 1, &logit[(part ? 45 : 30) + i]);
        }
    }
    linear(g, NH, NN, to);
    w = at;
    for (int n = 0; n < 3; n++) {
        for (int c = 0; c < NN; c++) c1[c] = ne[n][c] + to[c];
        gelu(c1, NN);
        at = w;
        linear(c1, NN, 1, &logit[67 + n]);
    }
    linear(g, NH, 5, &logit[70]);
    for (int c = 0; c < 5; c++) logit[70 + c] += gem[c];
    linear(g, NH, 1, &logit[75]);
    linear(g, NH, NH / 2, h); gelu(h, NH / 2); linear(h, NH / 2, 1, &V);

    float top = -1e30f, sum = 0;
    for (int a = 0; a < 76; a++) if (legal[a] > 0.5f && logit[a] > top) top = logit[a];
    for (int a = 0; a < 76; a++) sum += P[a] = legal[a] > 0.5f ? expf(logit[a] - top) : 0;
    for (int a = 0; a < 76; a++) P[a] /= sum;
}

/* ---- what js/expert.js calls */
float* EXPORT(weights_ptr)(void) { return W; }
int EXPORT(weights_len)(void) { return NW; }
int8_t* EXPORT(state_ptr)(void) { return IN; }
float* EXPORT(obs_ptr)(void) { return OBS; }
float* EXPORT(p_ptr)(void) { return P; }

/* Its card and noble lists as printed: level, colour, points, five costs; points, five needs. */
int8_t* EXPORT(table_ptr)(void) {
    int8_t* t = TABLE;
    for (int i = 0; i < 90; i++) {
        *t++ = (int8_t)(SPLENDOR_CARDS[i].tier + 1); *t++ = (int8_t)SPLENDOR_CARDS[i].color; *t++ = (int8_t)SPLENDOR_CARDS[i].points;
        for (int c = 0; c < 5; c++) *t++ = (int8_t)SPLENDOR_CARDS[i].cost[c];
    }
    for (int i = 0; i < 10; i++) {
        *t++ = (int8_t)SPLENDOR_NOBLES[i].points;
        for (int c = 0; c < 5; c++) *t++ = (int8_t)SPLENDOR_NOBLES[i].req[c];
    }
    return TABLE;
}

/* The state bytes -> its table, legal moves and input (as splendor_state_from_pydict in env/binding.c). */
static void set_table(void) {
    const int8_t* s = IN;
#define GET(dst, n) do { memcpy(dst, s, n); s += n; } while (0)
    memset(&ENV, 0, sizeof ENV);
    ENV.observations = OBS;
    ENV.opponent_type = SPLENDOR_OPP_EXTERNAL;
    GET(ENV.bank, 6); GET(ENV.nobles, 3); GET(ENV.deck_top, 3); GET(ENV.board, 12);
    GET(ENV.deck0, 40); GET(ENV.deck1, 30); GET(ENV.deck2, 20);
    for (int i = 0; i < 2; i++) {
        SplendorPlayer* p = &ENV.players[i];
        GET(p->gems, 6); GET(p->bonuses, 5); p->points = *s++; p->num_purchased = *s++; GET(p->purchased, 90);
        p->num_reserved = *s++; GET(p->reserved, 3); GET(p->reserved_blind, 3); p->num_nobles = *s++; GET(p->nobles_claimed, 3);
    }
    ENV.current_player = *s++; ENV.phase = *s++; ENV.pending_buy_action = *s++; GET(ENV.pending_pay, 5); ENV.pending_gold = *s++;
    ENV.half_turns = (uint8_t)*s++; ENV.final_round = *s++; ENV.done = *s++;
    splendor_compute_legal_mask(&ENV);
    splendor_write_obs(&ENV);
}
/* One look at what stands in OBS: P is filled, the value comes back (for the checks). */
float EXPORT(look)(void) { net(OBS); return V; }

/* A decision in pieces, so that the page's clock can end it: begin (one look at the position itself), then more tries
   as long as there is time, then the number of the move it likes best so far. All at once it is the original search. */
static void tries(int n) {
    static float leaf[SPLENDOR_OBS_DIM];
    uint8_t need;
    for (int i = 0; i < n; i++) {
        splendor_puct_lane_select(&LANE, &ENV, leaf, &need);
        if (!need) continue;
        net(leaf);
        splendor_puct_lane_backup(&LANE, P, V);
    }
}
void EXPORT(begin)(uint32_t hi, uint32_t lo) {
    set_table();
    LANE.nodes = NODES;
    LANE.max_nodes = MAX_TRIES + 1;
    splendor_puct_lane_begin(&LANE, &ENV, 1.5f, ((uint64_t)hi << 32) | lo);
    tries(1);
}
void EXPORT(more)(int n) { tries(n); }
int EXPORT(best)(void) { return splendor_puct_lane_best_action(&LANE); }
