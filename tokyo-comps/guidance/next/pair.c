/* Log density and gradient of `pair` (guidance/next/pair.py, which holds the same function in numpy; docs/NEXT.md, section 3).
 *
 * The arithmetic, the shared part of the model and the No-U-Turn move below are copied from arena/hier.c, whose rules hold here too: no library
 * function but sqrt, no contraction, no fast-math, so every machine gives the same bits. With STATE, SKEW and LINK off the density is the arena's
 * (a test says so).
 */
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

static double ex(double x) {                    /* e^x: x = k ln 2 + r, |r| <= ln 2 / 2, Taylor series of e^r */
    if (x > 700.0) x = 700.0;
    if (x < -700.0) return 0.0;
    double k = floor(x * 1.4426950408889634 + 0.5);
    double r = (x - k * 6.93147180369123816490e-01) - k * 1.90821492927058770002e-10;
    static const double inv[15] = {0, 1.0, 1.0 / 2, 1.0 / 3, 1.0 / 4, 1.0 / 5, 1.0 / 6, 1.0 / 7, 1.0 / 8, 1.0 / 9, 1.0 / 10, 1.0 / 11, 1.0 / 12,
                                   1.0 / 13, 1.0 / 14};
    double s = 1.0;
    for (int i = 14; i > 0; i--) s = 1.0 + s * r * inv[i];
    union { double d; uint64_t u; } two;
    two.u = (uint64_t)((int64_t)k + 1023) << 52;
    return s * two.d;
}

static double ln(double x) {                    /* x = 2^k m, sqrt(1/2) <= m < sqrt(2): 2 atanh((m - 1) / (m + 1)) */
    if (!(x > 0.0)) return -1.0e300;
    union { double d; uint64_t u; } v;
    v.d = x;
    int k = (int)((v.u >> 52) & 0x7ff) - 1023;
    v.u = (v.u & 0x000fffffffffffffULL) | 0x3ff0000000000000ULL;
    double m = v.d;
    if (m > 1.4142135623730951) { m *= 0.5; k++; }
    double s = (m - 1.0) / (m + 1.0), z = s * s, t = 1.0 / 21;
    t = t * z + 1.0 / 19; t = t * z + 1.0 / 17; t = t * z + 1.0 / 15; t = t * z + 1.0 / 13; t = t * z + 1.0 / 11;
    t = t * z + 1.0 / 9;  t = t * z + 1.0 / 7;  t = t * z + 1.0 / 5;  t = t * z + 1.0 / 3;  t = t * z + 1.0;
    return k * 6.93147180369123816490e-01 + (2.0 * s * t + k * 1.90821492927058770002e-10);
}

static double lgam(double x) {                  /* Stirling's series after shifting x above 10 */
    double shift = 0.0;
    while (x < 10.0) { shift += ln(x); x += 1.0; }
    double i = 1.0 / x, z = i * i;
    double series = i * (1.0 / 12 - z * (1.0 / 360 - z * (1.0 / 1260 - z * (1.0 / 1680 - z * (1.0 / 1188 - z * 691.0 / 360360)))));
    return (x - 0.5) * ln(x) - x + 0.91893853320467274178 + series - shift;
}

static double digam(double x) {
    double shift = 0.0;
    while (x < 10.0) { shift += 1.0 / x; x += 1.0; }
    double i = 1.0 / x, z = i * i;
    return ln(x) - 0.5 * i - z * (1.0 / 12 - z * (1.0 / 120 - z * (1.0 / 252 - z * (1.0 / 240 - z * (1.0 / 132 - z * 691.0 / 32760))))) - shift;
}

/* What a change y of the first half says about the state: ln((1 + |y|) / 2) and tanh(y / 2). Worked out here and not in numpy, whose log takes the
 * vector unit it finds: with and without AVX-512 the last digit differs, and a chain that starts from another digit ends as another chain. */
void pair_state(int n, const double *y, double *size, double *lean) {
    for (int k = 0; k < n; k++) {
        double up = ex(y[k]);
        size[k] = ln(0.5 * (1.0 + fabs(y[k])));
        lean[k] = y[k] > 700.0 ? 1.0 : (up - 1.0) / (up + 1.0);
    }
}

/* flags: which of the new parts are switched on */
enum { STATE = 1, SKEW = 2, LINK = 4 };
enum { L_RHO, C0, LT_C, M0, LT_M, LT_A, LAM, LT_W, KAPPA, LT_U, LT_H, L_NU, D0, LT_D, DELTA, A0, A1, L0, LT_L, GLOBALS };

static const double PI = 3.14159265358979323846;

/* a half-normal prior with scale s on t = exp(x), density of x: adds log density, returns t, adds to *g */
static double half_normal(double x, double s, double *lp, double *g) {
    double t = ex(x), z = t / s;
    *lp += x - 0.5 * z * z;
    *g += 1.0 - z * z;
    return t;
}

static double normal(double x, double mean, double sd, double *lp, double *g) {
    double z = (x - mean) / sd;
    *lp -= 0.5 * z * z;
    *g -= z / sd;
    return x;
}

typedef struct {                                /* the same fields in the same order as `Model` in pair.py */
    const double *prior;
    const int32_t *sector_of, *company, *year;
    const double *half, *w, *before, *y;
    const int32_t *loose_company;
    const double *loose_w;
    const double *size, *lean, *loss, *g1, *g2; /* ln((1 + |y|) / 2), tanh(y / 2), operating loss, growth of sales so far and in the rest */
    double *work;
    int32_t flags, companies, sectors, years, n, loose;
} Model;

double pair_logp(const double *q, double *g, const Model *model) {
    const double *prior = model->prior, *half = model->half, *w = model->w, *before = model->before, *y = model->y, *loose_w = model->loose_w;
    const double *size = model->size, *lean = model->lean, *loss = model->loss, *g1 = model->g1, *g2 = model->g2;
    const int32_t *sector_of = model->sector_of, *company = model->company, *year = model->year, *loose_company = model->loose_company;
    const int flags = model->flags, companies = model->companies, sectors = model->sectors, years = model->years, n = model->n, loose = model->loose;
    const int state = flags & STATE, skew = flags & SKEW, link = flags & LINK;
    double *work = model->work;
    const int dim = GLOBALS + 4 * sectors + 2 * years + 2 * companies;
    const double *zc = q + GLOBALS, *zm = zc + sectors, *zu = zm + sectors, *zh = zu + years, *za = zh + years, *zw = za + companies,
                 *zd = zw + companies, *zl = zd + sectors;
    double *gzc = g + GLOBALS, *gzm = gzc + sectors, *gzu = gzm + sectors, *gzh = gzu + years, *gza = gzh + years, *gzw = gza + companies,
           *gzd = gzw + companies, *gzl = gzd + sectors;
    double *scale = work, *gs = work + companies, *es = gs + companies, *a = es + companies, *ga = a + companies, *eh = ga + companies;
    double lp = 0.0;
    memset(g, 0, sizeof(double) * dim);
    memset(work, 0, sizeof(double) * (5 * companies + years));

    /* globals; one that is switched off is an independent standard normal */
    normal(q[L_RHO], 0.0, prior[0], &lp, &g[L_RHO]);
    normal(q[C0], prior[1], prior[2], &lp, &g[C0]);
    normal(q[M0], 0.0, prior[4], &lp, &g[M0]);
    normal(q[LAM], prior[7], prior[8], &lp, &g[LAM]);
    double tc = half_normal(q[LT_C], prior[3], &lp, &g[LT_C]), tm = half_normal(q[LT_M], prior[5], &lp, &g[LT_M]);
    double ta = half_normal(q[LT_A], prior[6], &lp, &g[LT_A]), tw = half_normal(q[LT_W], prior[9], &lp, &g[LT_W]);
    double kappa = normal(q[KAPPA], 0.0, prior[10], &lp, &g[KAPPA]);
    double tu = half_normal(q[LT_U], prior[11], &lp, &g[LT_U]), th = half_normal(q[LT_H], prior[12], &lp, &g[LT_H]);
    normal(q[L_NU], prior[13], prior[14], &lp, &g[L_NU]);
    double nu = 2.0 + ex(q[L_NU]), td = 0.0, tl = 0.0;
    normal(q[D0], 0.0, state ? prior[15] : 1.0, &lp, &g[D0]);
    if (state) td = half_normal(q[LT_D], prior[16], &lp, &g[LT_D]); else normal(q[LT_D], 0.0, 1.0, &lp, &g[LT_D]);
    normal(q[DELTA], 0.0, state ? prior[17] : 1.0, &lp, &g[DELTA]);
    normal(q[A0], 0.0, skew ? prior[18] : 1.0, &lp, &g[A0]);
    normal(q[A1], 0.0, skew ? prior[19] : 1.0, &lp, &g[A1]);
    normal(q[L0], link ? prior[20] : 0.0, link ? prior[21] : 1.0, &lp, &g[L0]);
    if (link) tl = half_normal(q[LT_L], prior[22], &lp, &g[LT_L]); else normal(q[LT_L], 0.0, 1.0, &lp, &g[LT_L]);

    /* effects */
    for (int s = 0; s < sectors; s++) {
        lp -= 0.5 * (zc[s] * zc[s] + zm[s] * zm[s] + zd[s] * zd[s] + zl[s] * zl[s]);
        gzc[s] -= zc[s]; gzm[s] -= zm[s]; gzd[s] -= zd[s]; gzl[s] -= zl[s];
    }
    for (int t = 0; t < years; t++) {
        lp -= 0.5 * (zu[t] * zu[t] + zh[t] * zh[t]);
        gzu[t] -= zu[t]; gzh[t] -= zh[t];
        eh[t] = ex(th * zh[t]);
    }
    double ek = ex(kappa);
    for (int i = 0; i < companies; i++) {
        a[i] = q[M0] + tm * zm[sector_of[i]] + ta * za[i];
        lp -= 0.5 * (za[i] * za[i] + zw[i] * zw[i]);
        gza[i] -= za[i]; gzw[i] -= zw[i];
        scale[i] = q[LAM] + tw * zw[i];         /* the log of the company's scale */
        es[i] = ex(scale[i]);
    }

    /* likelihood: sums over rows of d log p / d (log scale) go to gs[] per company, z_h[], kappa, z_d[] */
    double rho = 1.0 / (1.0 + ex(-q[L_RHO])), drho = rho * (1.0 - rho), g_rho = 0.0, g_nu = 0.0, sum = 0.0;
    double head = lgam(0.5 * (nu + 1.0)) - lgam(0.5 * nu) - 0.5 * ln(nu * PI);
    double stretch = 1.0 / sqrt(1.0 - rho * rho), log_stretch = ln(stretch);         /* a year met without the one before it: the spread of the process itself */
    for (int k = 0; k < n + loose; k++) {
        int linked = k < n, i = linked ? company[k] : loose_company[k - n], s = sector_of[i], t = linked ? year[k] : 0;
        double level = a[i], c = 0.0, lambda = 0.0, reach = 0.0, alpha = 0.0, mean = level, sd = es[i], log_sd = scale[i];
        if (linked) {
            c = q[C0] + tc * zc[s];
            mean = level + rho * (before[k] - level) - c * y[k] + tu * zu[t];
            sd *= eh[t] * (half[k] != 0.0 ? ek : 1.0);
            log_sd += th * zh[t] + (half[k] != 0.0 ? kappa : 0.0);
            if (link) { lambda = q[L0] + tl * zl[s]; reach = g2[k] - (1.0 - c) * g1[k]; mean += lambda * reach; }
            if (state) { double more = (q[D0] + td * zd[s]) * size[k] + q[DELTA] * loss[k]; sd *= ex(more); log_sd += more; }
            if (skew) alpha = q[A0] + q[A1] * lean[k];
        } else {
            sd *= stretch;
            log_sd += log_stretch;
        }
        double e = (linked ? w[k] : loose_w[k - n]) - mean, side = e > 0.0 ? 1.0 : -1.0;
        if (skew && linked) {                   /* the spread is sd e^alpha above the middle and sd e^-alpha below; the density stays whole by 1 / cosh(alpha) */
            double up = ex(alpha), down = 1.0 / up, both = up + down, slant = (up - down) / both;
            sd *= side > 0.0 ? up : down;
            sum -= ln(0.5 * both);
            alpha = slant;                      /* from here on: tanh(alpha) */
        }
        e /= sd;
        double v = 1.0 + e * e / nu, lv = ln(v), f = (nu + 1.0) / (nu * v), square = f * e * e;
        sum -= 0.5 * (nu + 1.0) * lv + log_sd;
        g_nu += 0.5 * (square / nu - lv);
        double dm = f * e / sd, ds = square - 1.0;           /* by the middle and by the log scale */
        gs[i] += ds;
        ga[i] += dm * (linked ? 1.0 - rho : 1.0);
        if (!linked) { g_rho += ds * rho / (1.0 - rho * rho); continue; }
        double dc = dm * (lambda * g1[k] - y[k]);
        g_rho += dm * (before[k] - level);
        g[C0] += dc; gzc[s] += tc * dc; g[LT_C] += tc * zc[s] * dc;
        gzu[t] += tu * dm; g[LT_U] += tu * zu[t] * dm;
        gzh[t] += th * ds; g[LT_H] += th * zh[t] * ds;
        if (half[k] != 0.0) g[KAPPA] += ds;
        if (link) { g[L0] += dm * reach; gzl[s] += tl * dm * reach; g[LT_L] += tl * zl[s] * dm * reach; }
        if (state) { g[D0] += ds * size[k]; gzd[s] += td * ds * size[k]; g[LT_D] += td * zd[s] * ds * size[k]; g[DELTA] += ds * loss[k]; }
        if (skew) { double da = side * square - alpha; g[A0] += da; g[A1] += da * lean[k]; }
    }
    lp += sum + (n + loose) * head;
    g[L_RHO] += g_rho * drho;
    for (int i = 0; i < companies; i++) {
        int s = sector_of[i];                   /* from the level back to what it is made of */
        g[LAM] += gs[i];
        g[M0] += ga[i];
        gzm[s] += tm * ga[i]; g[LT_M] += tm * zm[s] * ga[i];
        gza[i] += ta * ga[i]; g[LT_A] += ta * za[i] * ga[i];
        gzw[i] += tw * gs[i]; g[LT_W] += tw * zw[i] * gs[i];
    }
    double dhead = 0.5 * (digam(0.5 * (nu + 1.0)) - digam(0.5 * nu) - 1.0 / nu);
    g[L_NU] += (nu - 2.0) * (g_nu + (n + loose) * dhead);
    return lp;
}

/* ---------- one move of the No-U-Turn sampler (arena/nuts.py) ---------- */

enum { DEEPEST = 12 };
static const double DIVERGED = 1000.0;

typedef struct { double *q, *p, *g, lp; } State;
typedef struct { State left, right, chosen; double *momentum, log_weight, accept; int going, steps, diverged; } Tree;
typedef struct {
    const Model *model;
    const double *inverse, *coins;
    double step, energy0, *spare;
    int dim, coin;
    Tree pool[DEEPEST + 1][2];
} Walk;

static void copy_state(State *to, const State *from, int dim) {
    memcpy(to->q, from->q, sizeof(double) * dim); memcpy(to->p, from->p, sizeof(double) * dim); memcpy(to->g, from->g, sizeof(double) * dim);
    to->lp = from->lp;
}

static double energy(const Walk *k, const State *s) {
    double kinetic = 0.0;
    for (int i = 0; i < k->dim; i++) kinetic += s->p[i] * s->p[i] * k->inverse[i];
    double value = 0.5 * kinetic - s->lp;
    return isfinite(value) ? value : INFINITY;
}

static int onward(const Walk *k, const double *first, const double *last, const double *momentum, const double *extra) {
    double a = 0.0, b = 0.0;
    for (int i = 0; i < k->dim; i++) {
        double flow = k->inverse[i] * (momentum[i] + (extra ? extra[i] : 0.0));
        a += first[i] * flow; b += last[i] * flow;
    }
    return a > 0.0 && b > 0.0;
}

static double add_logs(double a, double b) {
    double hi = a > b ? a : b, lo = a > b ? b : a;
    return lo == -INFINITY ? hi : hi + ln(1.0 + ex(lo - hi));
}

/* a := a joined with its newer neighbour b */
static void join(Walk *k, Tree *a, const Tree *b, int direction, int biased) {
    double total = add_logs(a->log_weight, b->log_weight), coin = k->coins[k->coin++];
    double log_take = b->log_weight - (biased ? a->log_weight : total);
    const Tree *left = direction > 0 ? a : b, *right = direction > 0 ? b : a;
    int going = a->going && b->going;
    if (going) {
        for (int i = 0; i < k->dim; i++) k->spare[i] = a->momentum[i] + b->momentum[i];
        going = onward(k, left->left.p, right->right.p, k->spare, NULL)
             && onward(k, left->left.p, right->left.p, left->momentum, right->left.p)
             && onward(k, left->right.p, right->right.p, right->momentum, left->right.p);
    }
    if (b->going && ln(coin > 1e-300 ? coin : 1e-300) < log_take) copy_state(&a->chosen, &b->chosen, k->dim);
    for (int i = 0; i < k->dim; i++) a->momentum[i] += b->momentum[i];
    if (direction > 0) copy_state(&a->right, &b->right, k->dim); else copy_state(&a->left, &b->left, k->dim);
    a->log_weight = total; a->going = going; a->accept += b->accept; a->steps += b->steps; a->diverged |= b->diverged;
}

static void grow(Walk *k, Tree *out, const State *start, int direction, int depth) {
    if (depth == 0) {
        double e = direction * k->step;
        State *s = &out->left;
        for (int i = 0; i < k->dim; i++) {
            s->p[i] = start->p[i] + 0.5 * e * start->g[i];
            s->q[i] = start->q[i] + e * k->inverse[i] * s->p[i];
        }
        s->lp = pair_logp(s->q, s->g, k->model);
        for (int i = 0; i < k->dim; i++) s->p[i] += 0.5 * e * s->g[i];
        double error = energy(k, s) - k->energy0;
        out->diverged = !(error < DIVERGED);
        out->going = !out->diverged; out->log_weight = -error; out->steps = 1;
        out->accept = out->diverged ? 0.0 : (error > 0.0 ? ex(-error) : 1.0);
        copy_state(&out->right, s, k->dim); copy_state(&out->chosen, s, k->dim);
        memcpy(out->momentum, s->p, sizeof(double) * k->dim);
        return;
    }
    grow(k, out, start, direction, depth - 1);
    if (!out->going) return;
    Tree *second = &k->pool[depth][1];
    grow(k, second, direction > 0 ? &out->right : &out->left, direction, depth - 1);
    join(k, out, second, direction, 0);
}

static void new_state(State *s, int dim, double **at) {
    s->q = *at; s->p = *at + dim; s->g = *at + 2 * dim; *at += 3 * dim; s->lp = 0.0;
}

/* q, g, lp: the point, replaced by the new one; normals: dim standard normals; coins: 2^max_depth + 2 max_depth uniforms.
 * out: mean acceptance, depth, diverged, leaps. Returns 0, or 1 when there is no memory. */
int nuts_move(const Model *model, int dim, double *q, double *g, double *lp, const double *inverse, double step, int max_depth,
              const double *normals, const double *coins, double *out) {
    if (max_depth >= DEEPEST) return 1;
    size_t each = 10 * (size_t)dim;                 /* three states and a momentum sum a tree */
    double *memory = malloc(sizeof(double) * (each * 2 * (DEEPEST + 1) + dim)), *at = memory;
    if (!memory) return 1;
    Walk k = {.model = model, .inverse = inverse, .coins = coins, .step = step, .dim = dim, .coin = 0};
    for (int d = 0; d <= DEEPEST; d++) for (int j = 0; j < 2; j++) {
        Tree *t = &k.pool[d][j];
        new_state(&t->left, dim, &at); new_state(&t->right, dim, &at); new_state(&t->chosen, dim, &at);
        t->momentum = at; at += dim;
    }
    k.spare = at;
    Tree *path = &k.pool[DEEPEST][0], *grown = &k.pool[DEEPEST][1];
    memcpy(path->left.q, q, sizeof(double) * dim); memcpy(path->left.g, g, sizeof(double) * dim);
    path->left.lp = *lp;
    for (int i = 0; i < dim; i++) path->left.p[i] = normals[i] / sqrt(inverse[i]);
    copy_state(&path->right, &path->left, dim); copy_state(&path->chosen, &path->left, dim);
    memcpy(path->momentum, path->left.p, sizeof(double) * dim);
    path->log_weight = 0.0; path->accept = 0.0; path->going = 1; path->steps = 0; path->diverged = 0;
    k.energy0 = energy(&k, &path->left);
    int depth = 0;
    while (path->going && depth < max_depth) {
        int direction = k.coins[k.coin++] < 0.5 ? 1 : -1;
        grow(&k, grown, direction > 0 ? &path->right : &path->left, direction, depth);
        join(&k, path, grown, direction, 1);
        depth++;
    }
    memcpy(q, path->chosen.q, sizeof(double) * dim); memcpy(g, path->chosen.g, sizeof(double) * dim);
    *lp = path->chosen.lp;
    out[0] = path->accept / (path->steps ? path->steps : 1); out[1] = depth; out[2] = path->diverged; out[3] = path->steps;
    free(memory);
    return 0;
}
