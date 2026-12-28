/* The Gibbs sampler of guidance/scale/tree.py: company, industry and market as three levels of one normal tree.
 *
 * Given the spreads, the scales and the memory rho, everything else is linear and normal. Each company's level is integrated out into its
 * industry, each industry (level, carry, one shock a year) into the market, and the market is one small matrix: one pass up. The effects are then drawn from the
 * top down. The passes cost rows + industries x years^3, so the spreads and rho can be drawn with all effects integrated out, which
 * is what lets the chain move. Same arithmetic on every machine: exp, log and log-gamma are those of arena/hier.c.
 */
#include "../../arena/hier.c"

enum { RHO, T_A, T_M, T_C, T_V, T_U, LAM_, KAPPA_, D_, T_W, T_H, NU_, M0_, C0_, SHARED };
enum { MOST = 40 };                             /* 2 + years at most */

typedef struct {                                /* the same fields in the same order as `Problem` in tree.py */
    const double *prior;
    const int32_t *sector_of, *teaches, *first; /* rows of company i: first[i] .. first[i + 1] - 1 */
    const int32_t *year;                        /* -1: a year known without the year before it */
    const double *half, *w, *before, *y, *state;
    const int32_t *case_company, *case_year;
    const double *case_half, *case_before, *case_y, *case_state;
    double *shared, *effects, *centre, *scale, *levels;
    int32_t companies, sectors, years, rows, cases, warmup, draws, thin, with_state, with_industry_year;
    uint64_t seed;
} Problem;

typedef struct {
    const Problem *p;
    uint64_t s[4];
    int K, spare_ready;
    double spare, q[SHARED];
    double *a, *omega, *h, *lambda, *e2, *prec, *g, *f, *inv, *own, *step;
    double cell[MOST][2][2], loose[2];
    double *H, *b;                              /* per industry: K x K and K, after the companies were integrated out */
    double base, below;                         /* log density gathered at the company stage, and at the industry stage */
    double G[MOST * MOST], Gb[MOST], *M;        /* the market's matrix; per industry the factor of H + P */
    double width[SHARED];                       /* first step of a slice; follows the size of the moves during warm-up only */
    int failed, warming;
} Chain;

/* ---- random numbers: xoshiro256++, polar normals, Marsaglia and Tsang's gammas ---- */
static uint64_t rotl(uint64_t x, int k) { return (x << k) | (x >> (64 - k)); }
static double uniform(Chain *c) {
    uint64_t *s = c->s, r = rotl(s[0] + s[3], 23) + s[0], t = s[1] << 17;
    s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 45);
    return ((double)(r >> 11) + 0.5) * 1.1102230246251565e-16;
}
static double normal(Chain *c) {
    if (c->spare_ready) { c->spare_ready = 0; return c->spare; }
    double u, v, r;
    do { u = 2 * uniform(c) - 1; v = 2 * uniform(c) - 1; r = u * u + v * v; } while (r >= 1 || r == 0);
    double k = sqrt(-2 * ln(r) / r);
    c->spare = v * k; c->spare_ready = 1;
    return u * k;
}
static double gamma1(Chain *c, double shape) {  /* shape > 1 is all that is needed here: (nu + 1) / 2 with nu > 2 */
    double d = shape - 1.0 / 3, k = 1 / sqrt(9 * d);
    for (;;) {
        double x = normal(c), v = 1 + k * x;
        if (v <= 0) continue;
        v = v * v * v;
        if (ln(uniform(c)) < 0.5 * x * x + d - d * v + d * ln(v)) return d * v;
    }
}

/* ---- small dense matrices, row by row, lower triangle ---- */
static int factor(double *A, int n, double *logdet) {
    double sum = 0;
    for (int j = 0; j < n; j++)
        for (int i = j; i < n; i++) {
            double x = A[i * n + j];
            for (int k = 0; k < j; k++) x -= A[i * n + k] * A[j * n + k];
            if (i == j) {
                if (!(x > 0)) return 1;
                A[j * n + j] = sqrt(x);
                sum += ln(x);
            } else A[i * n + j] = x / A[j * n + j];
        }
    *logdet = sum;
    return 0;
}
static void forward(const double *L, double *x, int n) {
    for (int i = 0; i < n; i++) { for (int k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k]; x[i] /= L[i * n + i]; }
}
static void backward(const double *L, double *x, int n) {
    for (int i = n - 1; i >= 0; i--) { for (int k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k]; x[i] /= L[i * n + i]; }
}

/* ---- up the tree ---- */
static double rho_of(const Chain *c) { return 1 / (1 + ex(-c->q[RHO])); }

static void up_companies(Chain *c) {            /* companies -> industries; depends on rho and the companies' spread */
    const Problem *p = c->p;
    int K = c->K;
    double rho = rho_of(c), pa = ex(-2 * c->q[T_A]), loose = 1 - rho * rho, base = 0;
    memset(c->H, 0, sizeof(double) * (size_t)(p->sectors * K * K));
    memset(c->b, 0, sizeof(double) * (size_t)(p->sectors * K));
    for (int i = 0; i < p->companies; i++) {
        if (!p->teaches[i]) continue;
        double *H = c->H + p->sector_of[i] * K * K, *b = c->b + p->sector_of[i] * K;
        double A = pa, B = 0, q[MOST];
        int at[MOST], m = 2;
        at[0] = 0; at[1] = 1; q[0] = -pa; q[1] = 0;
        H[0] += pa;
        for (int j = p->first[i]; j < p->first[i + 1]; j++) {
            double prec = c->prec[j];
            if (p->year[j] < 0) {
                prec *= loose;
                base += 0.5 * ln(loose);
                A += prec; B += prec * p->w[j]; base -= 0.5 * prec * p->w[j] * p->w[j];
                continue;
            }
            int t = 2 + p->year[j], k;
            double r = p->w[j] - rho * p->before[j], y = p->y[j], px = prec * (1 - rho);
            H[K + 1] += prec * y * y; H[t * K + 1] -= prec * y; H[t * K + t] += prec;
            b[1] -= prec * y * r; b[t] += prec * r;
            A += px * (1 - rho); B += px * r; base -= 0.5 * prec * r * r;
            q[1] -= px * y;
            for (k = 2; k < m && at[k] != t; k++) {}
            if (k == m) { at[m] = t; q[m++] = 0; }
            q[k] += px;
        }
        for (int x = 0; x < m; x++) {
            b[at[x]] -= q[x] * B / A;
            for (int z = 0; z < m; z++) if (at[z] <= at[x]) H[at[x] * K + at[z]] -= q[x] * q[z] / A;
        }
        base += 0.5 * B * B / A - 0.5 * ln(A / pa);
    }
    c->base = base;
}

static void precisions(const Chain *c, double *P) {
    P[0] = ex(-2 * c->q[T_M]); P[1] = ex(-2 * c->q[T_C]);
    for (int k = 2; k < c->K; k++) P[k] = ex(-2 * c->q[T_V]);
}

static void up_industries(Chain *c) {           /* industries -> market */
    const Problem *p = c->p;
    int K = c->K;
    double P[MOST], half_log = 0, below = 0, logdet;
    precisions(c, P);
    for (int k = 0; k < K; k++) half_log += 0.5 * ln(P[k]);
    memset(c->G, 0, sizeof c->G); memset(c->Gb, 0, sizeof c->Gb);
    for (int s = 0; s < p->sectors; s++) {
        double *M = c->M + s * K * K, x[MOST], W[MOST * MOST];
        memcpy(M, c->H + s * K * K, sizeof(double) * (size_t)(K * K));
        for (int k = 0; k < K; k++) M[k * K + k] += P[k];
        if (factor(M, K, &logdet)) { c->failed = 1; return; }
        memcpy(x, c->b + s * K, sizeof(double) * (size_t)K);
        forward(M, x, K);
        for (int k = 0; k < K; k++) below += 0.5 * x[k] * x[k];
        below += half_log - 0.5 * logdet;
        for (int k = 0; k < K; k++) {           /* row k of W: L^-1 P e_k, zero before k */
            double *v = W + k * K;
            memset(v, 0, sizeof(double) * (size_t)K);
            v[k] = P[k];
            for (int i = k; i < K; i++) { for (int l = k; l < i; l++) v[i] -= M[i * K + l] * v[l]; v[i] /= M[i * K + i]; }
            for (int i = k; i < K; i++) c->Gb[k] += v[i] * x[i];
            c->G[k * K + k] += P[k];
            for (int l = 0; l <= k; l++) { double d = 0; for (int i = k; i < K; i++) d += v[i] * W[l * K + i]; c->G[k * K + l] -= d; }
        }
    }
    c->below = below;
}

static double top(Chain *c, double *L, double *x) {     /* the market: the log density of the data given spreads, scales and rho */
    const double *pr = c->p->prior;                     /* 1 c_mean, 2 c_sd, 4 m_sd */
    int K = c->K;
    double logdet, out = c->base + c->below, pu = ex(-2 * c->q[T_U]);
    memcpy(L, c->G, sizeof(double) * (size_t)(K * K));
    memcpy(x, c->Gb, sizeof(double) * (size_t)K);
    double p0 = 1 / (pr[4] * pr[4]), p1 = 1 / (pr[2] * pr[2]);
    L[0] += p0; L[K + 1] += p1; x[1] += p1 * pr[1];
    out += 0.5 * (ln(p0) + ln(p1) - p1 * pr[1] * pr[1]);
    for (int k = 2; k < K; k++) { L[k * K + k] += pu; out += 0.5 * ln(pu); }
    if (factor(L, K, &logdet)) { c->failed = 1; return -1e300; }
    forward(L, x, K);
    for (int k = 0; k < K; k++) out += 0.5 * x[k] * x[k];
    return out - 0.5 * logdet;
}

static double spread_prior(double x, double s) { double t = ex(x) / s; return x - 0.5 * t * t; }

static double marginal(Chain *c, int which, double at) {        /* log density of one of rho and the spreads, all effects integrated out */
    const double *pr = c->p->prior;
    double L[MOST * MOST], x[MOST], was = c->q[which];
    c->q[which] = at;
    if (which == RHO || which == T_A) up_companies(c);
    if (which != T_U) up_industries(c);
    double out = top(c, L, x);
    c->q[which] = was;
    double z = at / pr[0];
    return out + (which == RHO ? -0.5 * z * z : spread_prior(at, which == T_A ? pr[6] : which == T_M ? pr[5] : which == T_C ? pr[3] : which == T_U ? pr[11] : pr[15]));
}

/* ---- one number at a time: slice sampling with steps out (Neal 2003) ---- */
typedef double (*Density)(Chain *, const double *, double);
static double slice(Chain *c, Density f, const double *with, double x, double width, double low, double high) {
    double level = f(c, with, x) + ln(uniform(c)), left = x - width * uniform(c), right = left + width;
    for (int k = 0; k < 30 && left > low && f(c, with, left) > level; k++) left -= width;
    for (int k = 0; k < 30 && right < high && f(c, with, right) > level; k++) right += width;
    if (left < low) left = low;
    if (right > high) right = high;
    for (int k = 0; k < 200; k++) {
        double next = left + (right - left) * uniform(c);
        if (f(c, with, next) > level) return next;
        if (next < x) left = next; else right = next;
    }
    return x;
}
static double by_marginal(Chain *c, const double *with, double x) { return marginal(c, (int)with[0], x); }
/* with = {rows, sum of squares, prior mean, prior precision}: x is a log scale that `rows` normal errors share */
static double by_scale(Chain *c, const double *w, double x) { (void)c; return -w[0] * x - 0.5 * ex(-2 * x) * w[1] - 0.5 * w[3] * (x - w[2]) * (x - w[2]); }
/* with = {count, sum of squares, prior scale}: x is the log spread of `count` effects */
static double by_spread(Chain *c, const double *w, double x) { (void)c; return spread_prior(x, w[2]) - w[0] * x - 0.5 * ex(-2 * x) * w[1]; }

/* A row's squared error in units of its present scale is e2 lambda inv. inv = exp(-2 log scale) follows every change by a factor, one exponential for a
   group instead of one for a row, and is worked out afresh once a sweep. */
static void fresh(Chain *c, double d) {
    const Problem *p = c->p;
    for (int i = 0; i < p->companies; i++) for (int j = p->first[i]; j < p->first[i + 1]; j++) {
        double x = c->q[LAM_] + c->omega[i];
        if (p->year[j] >= 0) x += c->h[p->year[j]] + c->q[KAPPA_] * p->half[j] + d * p->state[j];
        c->inv[j] = ex(-2 * x);
    }
}
/* by_company and by_year may be NULL; the numbers are added to the log scales */
static void change(Chain *c, double all, double regime, const double *by_year, const double *by_company) {
    const Problem *p = c->p;
    double of_year[MOST][2];
    for (int t = 0; t < p->years; t++) for (int on = 0; on < 2; on++) of_year[t][on] = ex(-2 * ((by_year ? by_year[t] : 0) + on * regime));
    all = ex(-2 * all);
    for (int i = 0; i < p->companies; i++) {
        double k = by_company ? all * ex(-2 * by_company[i]) : all;
        for (int j = p->first[i]; j < p->first[i + 1]; j++) c->inv[j] *= p->year[j] < 0 ? k : k * of_year[p->year[j]][p->half[j] > 0];
    }
}
static void gather(Chain *c) {                  /* counts and sums of squares: by company; by year without and with a half-year report; loose years */
    const Problem *p = c->p;
    memset(c->cell, 0, sizeof c->cell); memset(c->loose, 0, sizeof c->loose);
    for (int i = 0; i < p->companies; i++) {
        double sum = 0;
        for (int j = p->first[i]; j < p->first[i + 1]; j++) {
            double v = c->e2[j] * c->lambda[j] * c->inv[j];
            sum += v;
            if (!p->teaches[i]) continue;
            double *to = p->year[j] < 0 ? c->loose : c->cell[p->year[j]][p->half[j] > 0];
            to[0]++; to[1] += v;
        }
        c->own[2 * i] = p->first[i + 1] - p->first[i]; c->own[2 * i + 1] = sum;
    }
}
static double by_state(Chain *c, const double *w, double x) {   /* inv without the state */
    const Problem *p = c->p;
    double out = -0.5 * x * x * w[0];
    for (int i = 0; i < p->companies; i++) if (p->teaches[i])
        for (int j = p->first[i]; j < p->first[i + 1]; j++) if (p->year[j] >= 0) out -= x * p->state[j] + 0.5 * c->e2[j] * c->lambda[j] * c->inv[j] * ex(-2 * x * p->state[j]);
    return out;
}
static double by_nu(Chain *c, const double *w, double x) {      /* lambda integrated out; the logarithm of eight factors at a time */
    const Problem *p = c->p;
    double nu = 2 + ex(x), z = (x - w[0]) / w[1], out = 0, product = 1;
    int n = 0;
    for (int i = 0; i < p->companies; i++) if (p->teaches[i])
        for (int j = p->first[i]; j < p->first[i + 1]; j++) { product *= 1 + c->e2[j] * c->inv[j] / nu; if (++n % 8 == 0) { out -= ln(product); product = 1; } }
    out -= ln(product);
    return 0.5 * (nu + 1) * out + n * (lgam(0.5 * (nu + 1)) - lgam(0.5 * nu) - 0.5 * ln(nu)) - 0.5 * z * z;
}
/* All scales of the companies (or of the years) stretched together with their spread, x = log of the factor. with = {T_W or T_H, prior scale} */
static double by_stretch(Chain *c, const double *w, double x) {
    const Problem *p = c->p;
    int own = (int)w[0] == T_W;
    double k = ex(x) - 1, out = 0;
    if (own) { for (int i = 0; i < p->companies; i++) if (p->teaches[i]) { double v = k * c->omega[i]; out -= c->own[2 * i] * v + 0.5 * ex(-2 * v) * c->own[2 * i + 1]; } }
    else for (int t = 0; t < p->years; t++) { double v = k * c->h[t]; out -= (c->cell[t][0][0] + c->cell[t][1][0]) * v + 0.5 * ex(-2 * v) * (c->cell[t][0][1] + c->cell[t][1][1]); }
    return out + spread_prior(c->q[(int)w[0]] + x, w[1]);
}
/* kappa against the years' scales. Half-year reports came to nearly all companies in the same years, so the data hardly tell the two apart: kappa
   moves by x and each year's h by -x times the share of such reports in that year. with = {prior precision of kappa, of h} */
static double part_of(const Chain *c, int t) { double n = c->cell[t][0][0] + c->cell[t][1][0]; return n > 0 ? c->cell[t][1][0] / n : 0; }
static double by_regime(Chain *c, const double *w, double x) {
    double k = c->q[KAPPA_] + x, out = -0.5 * k * k * w[0];
    for (int t = 0; t < c->p->years; t++) {
        double part = part_of(c, t), h = c->h[t] - x * part, off = -x * part, on = x * (1 - part);
        out -= 0.5 * w[1] * h * h + c->cell[t][0][0] * off + c->cell[t][1][0] * on + 0.5 * (c->cell[t][0][1] * ex(-2 * off) + c->cell[t][1][1] * ex(-2 * on));
    }
    return out;
}

/* the same for a number of the chain, with a step that has learned its size: three times the mean move */
static double learned(Chain *c, Density f, const double *with, int which, double low, double high) {
    double was = c->q[which], next = slice(c, f, with, was, c->width[which], low, high);
    if (c->warming) c->width[which] += 0.05 * (3 * fabs(next - was) + 1e-3 - c->width[which]);
    return next;
}

/* ---- down the tree ---- */
static void down(Chain *c) {                     /* after both passes up */
    const Problem *p = c->p;
    int K = c->K;
    double L[MOST * MOST], x[MOST], P[MOST];
    top(c, L, x);
    if (c->failed) return;
    for (int k = 0; k < K; k++) x[k] += normal(c);
    backward(L, x, K);
    memcpy(c->g, x, sizeof(double) * (size_t)K);
    precisions(c, P);
    for (int s = 0; s < p->sectors; s++) {
        double *f = c->f + s * K;
        for (int k = 0; k < K; k++) f[k] = c->b[s * K + k] + P[k] * c->g[k];
        forward(c->M + s * K * K, f, K);
        for (int k = 0; k < K; k++) f[k] += normal(c);
        backward(c->M + s * K * K, f, K);
    }
    double rho = rho_of(c), pa = ex(-2 * c->q[T_A]), loose = 1 - rho * rho;
    for (int i = 0; i < p->companies; i++) {    /* a company that does not teach learns its own level all the same */
        const double *f = c->f + p->sector_of[i] * K;
        double A = pa, B = pa * f[0];
        for (int j = p->first[i]; j < p->first[i + 1]; j++) {
            if (p->year[j] < 0) { A += c->prec[j] * loose; B += c->prec[j] * loose * p->w[j]; continue; }
            double r = p->w[j] - rho * p->before[j] + f[1] * p->y[j] - f[2 + p->year[j]];
            A += c->prec[j] * (1 - rho) * (1 - rho); B += c->prec[j] * (1 - rho) * r;
        }
        double a = c->a[i] = B / A + normal(c) / sqrt(A);
        for (int j = p->first[i]; j < p->first[i + 1]; j++) {
            double e = p->year[j] < 0 ? (p->w[j] - a) * sqrt(loose) : p->w[j] - a - rho * (p->before[j] - a) + f[1] * p->y[j] - f[2 + p->year[j]];
            c->e2[j] = e * e;
        }
    }
    c->q[M0_] = c->g[0]; c->q[C0_] = c->g[1];
}

static double scale_of(Chain *c, double count, double sum, double now, double precision) {       /* one effect on the log scale, given what it now is */
    double with[4] = {count, sum * ex(2 * now), 0, precision};
    return count > 0 ? slice(c, by_scale, with, now, 0.5, -20, 20) : normal(c) / sqrt(precision);
}

static void scales(Chain *c) {
    const Problem *p = c->p;
    const double *pr = p->prior;                /* 7 lam mean, 8 sd, 9 omega, 10 kappa, 12 h, 13 14 nu, 16 state */
    double *q = c->q, *step = c->step, move[MOST], n = 0, sum = 0, was;
    int N = p->companies, T = p->years;
    fresh(c, 0);
    if (p->with_state) {
        double with = 1 / (pr[16] * pr[16]);
        q[D_] = learned(c, by_state, &with, D_, -5, 5);
        fresh(c, q[D_]);
    }
    gather(c);
    for (int t = 0; t < T; t++) { n += c->cell[t][1][0]; sum += c->cell[t][1][1]; }
    was = q[KAPPA_];
    q[KAPPA_] = scale_of(c, n, sum, was, 1 / (pr[10] * pr[10]));
    change(c, 0, q[KAPPA_] - was, NULL, NULL); gather(c);
    double ph = ex(-2 * q[T_H]), pw = ex(-2 * q[T_W]), p0 = 1 / (pr[8] * pr[8]);
    for (int t = 0; t < T; t++) { was = c->h[t]; c->h[t] = scale_of(c, c->cell[t][0][0] + c->cell[t][1][0], c->cell[t][0][1] + c->cell[t][1][1], was, ph); move[t] = c->h[t] - was; }
    change(c, 0, 0, move, NULL); gather(c);
    for (int i = 0; i < N; i++) { was = c->omega[i]; c->omega[i] = scale_of(c, c->own[2 * i], c->own[2 * i + 1], was, pw); step[i] = c->omega[i] - was; }
    change(c, 0, 0, NULL, step); gather(c);
    /* the two spreads: once given their effects, once with the effects stretched along */
    double w2 = 0, h2 = 0, teachers = 0;
    for (int i = 0; i < N; i++) if (p->teaches[i]) { w2 += c->omega[i] * c->omega[i]; teachers++; }
    for (int t = 0; t < T; t++) h2 += c->h[t] * c->h[t];
    double vw[3] = {teachers, w2, pr[9]}, vh[3] = {T, h2, pr[12]}, sw[2] = {T_W, pr[9]}, sh[2] = {T_H, pr[12]};
    q[T_W] = slice(c, by_spread, vw, q[T_W], 0.5, -8, 4);
    q[T_H] = slice(c, by_spread, vh, q[T_H], 0.7, -8, 4);
    double k = slice(c, by_stretch, sw, 0, 0.3, -8 - q[T_W], 4 - q[T_W]), l;
    q[T_W] += k; k = ex(k) - 1;
    for (int i = 0; i < N; i++) { step[i] = k * c->omega[i]; c->omega[i] += step[i]; }
    change(c, 0, 0, NULL, step); gather(c);
    l = slice(c, by_stretch, sh, 0, 0.5, -8 - q[T_H], 4 - q[T_H]);
    q[T_H] += l; l = ex(l) - 1;
    for (int t = 0; t < T; t++) { move[t] = l * c->h[t]; c->h[t] += move[t]; }
    change(c, 0, 0, move, NULL); gather(c);
    /* the common scale: by itself; against the companies' (nothing changes for the data); against the years', which only loose years feel */
    n = c->loose[0]; sum = c->loose[1];
    for (int t = 0; t < T; t++) for (int on = 0; on < 2; on++) { n += c->cell[t][on][0]; sum += c->cell[t][on][1]; }
    was = q[LAM_];
    double vl[4] = {n, sum * ex(2 * was), pr[7], p0};
    q[LAM_] = slice(c, by_scale, vl, was, 0.1, -20, 20);
    change(c, q[LAM_] - was, 0, NULL, NULL); gather(c);
    double A = p0, B = p0 * (pr[7] - q[LAM_]), d;
    pw = ex(-2 * q[T_W]); ph = ex(-2 * q[T_H]);
    for (int i = 0; i < N; i++) if (p->teaches[i]) { A += pw; B += pw * c->omega[i]; }
    d = B / A + normal(c) / sqrt(A);
    q[LAM_] += d;
    for (int i = 0; i < N; i++) c->omega[i] -= d;
    A = p0; B = p0 * (pr[7] - q[LAM_]);
    for (int t = 0; t < T; t++) { A += ph; B += ph * c->h[t]; }
    double vs[4] = {c->loose[0], c->loose[1], B / A, A};
    d = slice(c, by_scale, vs, 0, 0.2, -20, 20);
    q[LAM_] += d;
    for (int t = 0; t < T; t++) { c->h[t] -= d; move[t] = -d; }
    change(c, d, 0, move, NULL); gather(c);
    double vr[2] = {1 / (pr[10] * pr[10]), ph};
    d = slice(c, by_regime, vr, 0, 0.3, -10, 10);
    q[KAPPA_] += d;
    for (int t = 0; t < T; t++) { move[t] = -d * part_of(c, t); c->h[t] += move[t]; }
    change(c, 0, d, move, NULL); gather(c);
    /* a company that does not teach takes the shared numbers as they now are */
    for (int i = 0; i < N; i++) { step[i] = 0; if (!p->teaches[i]) { was = c->omega[i]; c->omega[i] = scale_of(c, c->own[2 * i], c->own[2 * i + 1], was, pw); step[i] = c->omega[i] - was; } }
    change(c, 0, 0, NULL, step);
    /* tails: nu with the weights integrated out, then the weights */
    double vn[2] = {pr[13], pr[14]};
    q[NU_] = learned(c, by_nu, vn, NU_, -6, 9);
    double nu = 2 + ex(q[NU_]);
    for (int j = 0; j < p->rows; j++) c->lambda[j] = gamma1(c, 0.5 * (nu + 1)) / (0.5 * (nu + c->e2[j] * c->inv[j]));
}

static void sweep(Chain *c) {
    const Problem *p = c->p;
    static const int order[6] = {T_U, T_V, T_C, T_M, T_A, RHO};
    fresh(c, c->q[D_]);
    for (int j = 0; j < p->rows; j++) c->prec[j] = c->lambda[j] * c->inv[j];
    up_companies(c); up_industries(c);
    for (int k = 0; k < 6; k++) {
        int which = order[k];
        if (which == T_V && !p->with_industry_year) continue;
        double with = which, low = which == RHO ? -12 : -8, high = which == RHO ? 12 : 4;
        c->q[which] = learned(c, by_marginal, &with, which, low, high);
        if (which == RHO || which == T_A) up_companies(c);
        if (which != T_U) up_industries(c);
        if (c->failed) return;
    }
    down(c);
    if (!c->failed) scales(c);
}

static void seed(Chain *c, uint64_t x) {
    for (int k = 0; k < 4; k++) { x += 0x9e3779b97f4a7c15ULL; uint64_t z = x; z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL; z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL; c->s[k] = z ^ (z >> 31); }
}

static int begin(Chain *c, const Problem *p) {
    memset(c, 0, sizeof *c);
    c->p = p; c->K = 2 + p->years;
    size_t n = (size_t)p->rows, N = (size_t)p->companies, K = (size_t)c->K, S = (size_t)p->sectors;
    double *all = calloc(4 * n + 5 * N + (size_t)p->years + K + S * (2 * K * K + 2 * K), sizeof(double));
    if (!all) return 1;
    c->a = all; c->omega = c->a + N; c->h = c->omega + N; c->lambda = c->h + p->years; c->e2 = c->lambda + n; c->prec = c->e2 + n;
    c->g = c->prec + n; c->f = c->g + K; c->H = c->f + S * K; c->b = c->H + S * K * K; c->M = c->b + S * K;
    c->inv = c->M + S * K * K; c->own = c->inv + n; c->step = c->own + 2 * N;
    seed(c, p->seed);
    double *q = c->q;
    const double *pr = p->prior;
    q[RHO] = 0.5 * normal(c); q[T_A] = 0.3 * normal(c); q[T_M] = -0.7 + 0.5 * normal(c); q[T_C] = -1.6 + 0.5 * normal(c); q[T_U] = -1.6 + 0.5 * normal(c);
    q[T_V] = p->with_industry_year ? -1.6 + 0.5 * normal(c) : -8;
    q[LAM_] = pr[7] + 0.5 * normal(c); q[T_W] = -1.6 + 0.5 * normal(c); q[T_H] = -1.6 + 0.5 * normal(c); q[NU_] = pr[13] + 0.5 * normal(c);
    for (size_t j = 0; j < n; j++) c->lambda[j] = 1;
    for (int k = 0; k < SHARED; k++) c->width[k] = 0.5;
    return 0;
}

int tree_sample(const Problem *p) {
    Chain c;
    if (2 + p->years > MOST) return 3;
    if (begin(&c, p)) return 1;
    int K = c.K;
    for (int d = -p->warmup; d < p->draws * p->thin; d++) {
        c.warming = d < 0;
        sweep(&c);
        if (c.failed) { free(c.a); return 2; }
        if (d < 0 || (d + 1) % p->thin) continue;
        int k = d / p->thin;
        memcpy(p->shared + k * SHARED, c.q, sizeof c.q);
        double *out = p->effects + k * (K + p->years + p->sectors * K);      /* market, scales of the years, industries */
        memcpy(out, c.g, sizeof(double) * (size_t)K);
        memcpy(out + K, c.h, sizeof(double) * (size_t)p->years);
        memcpy(out + K + p->years, c.f, sizeof(double) * (size_t)(p->sectors * K));
        if (p->levels) { memcpy(p->levels + 2 * k * p->companies, c.a, sizeof(double) * (size_t)p->companies); memcpy(p->levels + (2 * k + 1) * p->companies, c.omega, sizeof(double) * (size_t)p->companies); }
        double rho = rho_of(&c);
        for (int m = 0; m < p->cases; m++) {
            int i = p->case_company[m], t = p->case_year[m];
            const double *f = c.f + p->sector_of[i] * K;
            p->centre[(size_t)k * (size_t)p->cases + (size_t)m] = c.a[i] + rho * (p->case_before[m] - c.a[i]) - f[1] * p->case_y[m] + f[2 + t];
            p->scale[(size_t)k * (size_t)p->cases + (size_t)m] = ex(c.q[LAM_] + c.omega[i] + c.h[t] + c.q[KAPPA_] * p->case_half[m] + c.q[D_] * p->case_state[m]);
        }
    }
    free(c.a);
    return 0;
}

/* ln((1 + |y|) / 2), here and not in numpy, so that every machine starts its chains from the same digits. */
void tree_state(int32_t n, const double *y, double *out) { for (int32_t k = 0; k < n; k++) out[k] = ln((1 + fabs(y[k])) / 2); }

/* The log density of the data given rho, the spreads and the rows' precisions, effects integrated out. For the test against a dense matrix. */
double tree_marginal(const Problem *p, const double *q, const double *prec) {
    Chain c;
    double L[MOST * MOST], x[MOST];
    if (2 + p->years > MOST || begin(&c, p)) return -1e300;
    memcpy(c.q, q, sizeof c.q);
    memcpy(c.prec, prec, sizeof(double) * (size_t)p->rows);
    up_companies(&c); up_industries(&c);
    double out = top(&c, L, x);
    free(c.a);
    return c.failed ? -1e300 : out;
}
