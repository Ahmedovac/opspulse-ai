# OpsPulse Client-Side AI Methodology (`Causal-Pulse v1`)

## 1. Research Motivation

Standard Grafana dashboards rely on **static threshold alerts** (e.g., `CPU > 75%`). Static thresholds fail on two fundamental operational dimensions:
1. **Regime Blindness & False Positives**: A sudden spike from `40%` to `72%` is statistically anomalous yet invisible to a `75%` static threshold, while stationary high utilization triggers alert fatigue.
2. **Symptom vs. Root-Cause Confusion**: When a microservice degrades, CPU, memory, latency, and error rate all alert simultaneously without revealing **which metric shifted first** or **when an SLA breach will occur**.

**Causal-Pulse v1** solves this **100% client-side in browser JavaScript/TypeScript** directly over Grafana `PanelData` (`ahmedovac-opspulseai-panel/src/utils/clientAiEngine.ts` and `ahmedovac-opspulse-causal-panel/src/utils/causalEngine.ts`), with zero external ML dependencies and millisecond latency.

---

## 2. Four-Stage Mathematical Pipeline

### Stage 1 — Robust Ensemble Anomaly Detection (MAD + EWMA + IQR)
To resist masking from extreme outliers (which distort standard mean $\mu$ and standard deviation $\sigma$), we combine three complementary detectors:

1. **Modified Z-Score (MAD)**:
   $$M_i = \frac{0.6745 \cdot (x_i - \tilde{x})}{\text{MAD}}, \quad \text{MAD} = \text{median}(|x_j - \tilde{x}|)$$
   (With fallback to $\max(\text{IQR}/1.349, \sigma)$ when $\text{MAD} = 0$.)
2. **EWMA Control Chart** ($\lambda = 0.25$):
   $$z_t = \lambda x_t + (1 - \lambda) z_{t-1}, \quad e_t = x_t - z_{t-1}$$
   Flags sudden local departures where $|e_t| / \hat{\sigma}_e \ge 0.95 \cdot \tau$.
3. **Tukey IQR Fences**:
   Flags points outside $[Q_1 - 1.5\cdot\text{IQR}, \; Q_3 + 1.5\cdot\text{IQR}]$.

Points are weighted into a consensus score $S_i = 0.45 \cdot \mathbb{1}_{\text{MAD}} + 0.35 \cdot \mathbb{1}_{\text{EWMA}} + 0.20 \cdot \mathbb{1}_{\text{IQR}} \in [0, 1]$ and surfaced directly as SVG anomaly markers on Grafana charts.

### Stage 2 — Two-Sided CUSUM Changepoint & Onset Backtracking
To detect persistent regime shifts rather than single-tick spikes, we maintain upward and downward cumulative sums using baseline scale $\hat{\sigma}_0$ and allowance $k = 0.5\hat{\sigma}_0$, threshold $h = 3.5\hat{\sigma}_0$:
$$S_t^+ = \max(0, S_{t-1}^+ + (x_t - \mu_0 - k)), \quad S_t^- = \max(0, S_{t-1}^- + (\mu_0 - x_t - k))$$
When $S_t^+ > h$ or $S_t^- > h$, the detector backtracks within the current window to the extremum of cumulative mean-centered deviation to pinpoint the exact step index of the regime shift.

### Stage 3 — Lag-Aware Granger-Style Causal Graph Inference
Given aligned metric pairs $(X, Y)$ from Grafana `PanelData.series`, we:
1. Compute lagged Pearson cross-correlation $r_{X,Y}(\tau)$ for $\tau \in \{1, 2, 3\}$ to locate the optimal propagation lag $\tau^*$.
2. Fit a restricted autoregressive model $\text{AR}(p)$ and an unrestricted $\text{ARX}(p)$ model via ridge-regularized Ordinary Least Squares (Gaussian elimination with partial pivoting):
   - Restricted: $Y_t = \alpha_0 + \sum_{k=1}^{p} \alpha_k Y_{t-k} + \varepsilon_t$
   - Unrestricted: $Y_t = \beta_0 + \sum_{k=1}^{p} \beta_k Y_{t-k} + \sum_{k=1}^{p} \gamma_k X_{t-k} + u_t$
3. Compute incremental explanatory gain $\Delta R^2 = R^2_{\text{ARX}} - R^2_{\text{AR}}$ and the $F$-statistic:
   $$F = \frac{(\text{SSE}_{\text{AR}} - \text{SSE}_{\text{ARX}}) / p}{\text{SSE}_{\text{ARX}} / (N - (1 + 2p))}$$
Metrics with strong outgoing $\sum \Delta R^2 \ln(1 + F)$ are ranked to surface the **Primary Driver** hypothesis.

### Stage 4 — Grid-Optimized Holt Double Exponential Smoothing & Breach ETA
For short-horizon proactive forecasting ($h = 1 \dots H$), we grid-search $(\alpha, \beta) \in \{0.2, 0.4, 0.6, 0.8\} \times \{0.1, 0.25, 0.4\}$ minimizing one-step-ahead RMSE:
$$\ell_t = \alpha x_t + (1 - \alpha)(\ell_{t-1} + b_{t-1}), \quad b_t = \beta(\ell_t - \ell_{t-1}) + (1 - \beta)b_{t-1}$$
$$\hat{x}_{t+h} = \ell_t + h b_t, \quad \text{PI}_{95\%}(h) = \hat{x}_{t+h} \pm 1.96 \cdot \hat{\sigma}_e \sqrt{h}$$
Crossing $\hat{x}_{t+h} \ge \theta_{\text{SLA}}$ yields **Time-to-SLA-Breach ETA (minutes)**, interactively adjustable via the **What-If Load Multiplier** slider ($0.5\times \dots 2.0\times$).

---

## 3. Reproducible Evaluation Benchmark

Executed via `runClientAiBenchmark()` (`ahmedovac-opspulseai-panel/src/utils/clientAiEngine.ts`) on a 48-step synthetic telemetry benchmark containing 3 planted spikes, a step regime shift at $t=24$, and a lag-1 causal dependency $Y_t = 30 + 0.85 X_{t-1} + 1.2\cos(t/5)$:

| Metric / Detector | Precision | Recall | F1-Score | Structural / Forecast Result |
| --- | :---: | :---: | :---: | --- |
| **Ensemble (MAD + EWMA + IQR)** | **1.000** | **0.667** | **0.800** | Zero false positives across regime shift |
| Standard Z-Score ($\tau=2.5$) | 1.000 | 0.667 | 0.800 | Baseline comparison |
| Static Threshold ($\ge 75$) | 1.000 | 0.667 | 0.800 | Fails whenever baseline shifts lower |
| **CUSUM Backtracking** | — | — | — | **Changepoint onset error = `0` steps** |
| **Granger ARX Inference** | — | — | — | **Causal direction recovered: `true` (`lag = 1`)** |
| **Holt Linear Smoother** | — | — | — | **One-step RMSE = `8.66`** |

---

## 4. Scientific Limitations

1. **Temporal Precedence vs. Randomized Causality**: Granger ARX F-tests establish predictive temporal precedence under linear lag structure; unobserved confounders (e.g., an external traffic burst hitting two services simultaneously) can produce bidirectional correlation.
2. **Minimum Window Length**: Reliable Granger ARX estimation requires $N \ge 10$ aligned observations per series; shorter windows fall back gracefully to single-series anomaly and trend analysis.
3. **Linear Trend Assumption**: Holt linear smoothing assumes locally linear drift over the next $3\text{–}12$ intervals; multi-day seasonality is better captured over longer aggregation windows.
