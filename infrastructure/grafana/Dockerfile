# Multi-stage Grafana image that compiles the Go datasource backend and all 4 React/TS plugins
# inside Docker so evaluators can run `docker compose up -d --build` with zero local Go/Node/Mage setup.

FROM --platform=$BUILDPLATFORM golang:1.26-alpine AS go-builder
ARG TARGETOS=linux
ARG TARGETARCH
WORKDIR /src/datasource
COPY ahmedovac-opspulse-datasource/go.mod ahmedovac-opspulse-datasource/go.sum ./
RUN go mod download
COPY ahmedovac-opspulse-datasource/pkg ./pkg
RUN mkdir -p /out && \
    CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build \
      -ldflags="-w -s -X 'github.com/grafana/grafana-plugin-sdk-go/build.buildInfoJSON={\"version\":\"1.0.0\"}'" \
      -o /out/gpx_opspulse_${TARGETOS}_${TARGETARCH} ./pkg

FROM node:24-slim AS node-builder
WORKDIR /src

# 1. Datasource frontend
COPY ahmedovac-opspulse-datasource/package.json ahmedovac-opspulse-datasource/package-lock.json ./ahmedovac-opspulse-datasource/
RUN cd ahmedovac-opspulse-datasource && npm ci
COPY ahmedovac-opspulse-datasource ./ahmedovac-opspulse-datasource
RUN cd ahmedovac-opspulse-datasource && npm run build

# 2. Primary OpsPulse AI panel
COPY ahmedovac-opspulseai-panel/package.json ahmedovac-opspulseai-panel/package-lock.json ./ahmedovac-opspulseai-panel/
RUN cd ahmedovac-opspulseai-panel && npm ci
COPY ahmedovac-opspulseai-panel ./ahmedovac-opspulseai-panel
RUN cd ahmedovac-opspulseai-panel && npm run build

# 3. Additional Panel #2: Live WebSocket Topology & Stream
COPY ahmedovac-opspulse-live-panel/package.json ahmedovac-opspulse-live-panel/package-lock.json ./ahmedovac-opspulse-live-panel/
RUN cd ahmedovac-opspulse-live-panel && npm ci
COPY ahmedovac-opspulse-live-panel ./ahmedovac-opspulse-live-panel
RUN cd ahmedovac-opspulse-live-panel && npm run build

# 4. Additional Panel #3: AI Causal & Forecast Studio
COPY ahmedovac-opspulse-causal-panel/package.json ahmedovac-opspulse-causal-panel/package-lock.json ./ahmedovac-opspulse-causal-panel/
RUN cd ahmedovac-opspulse-causal-panel && npm ci
COPY ahmedovac-opspulse-causal-panel ./ahmedovac-opspulse-causal-panel
RUN cd ahmedovac-opspulse-causal-panel && npm run build

FROM grafana/grafana-enterprise:13.2.4
ARG TARGETOS=linux
ARG TARGETARCH

USER root
RUN mkdir -p \
    /var/lib/grafana/plugins/ahmedovac-opspulse-datasource \
    /var/lib/grafana/plugins/ahmedovac-opspulseai-panel \
    /var/lib/grafana/plugins/ahmedovac-opspulse-live-panel \
    /var/lib/grafana/plugins/ahmedovac-opspulse-causal-panel

COPY --from=node-builder /src/ahmedovac-opspulse-datasource/dist /var/lib/grafana/plugins/ahmedovac-opspulse-datasource
COPY --from=go-builder /out/gpx_opspulse_${TARGETOS}_${TARGETARCH} /var/lib/grafana/plugins/ahmedovac-opspulse-datasource/gpx_opspulse_${TARGETOS}_${TARGETARCH}
RUN chmod +x /var/lib/grafana/plugins/ahmedovac-opspulse-datasource/gpx_opspulse_${TARGETOS}_${TARGETARCH}

COPY --from=node-builder /src/ahmedovac-opspulseai-panel/dist /var/lib/grafana/plugins/ahmedovac-opspulseai-panel
COPY --from=node-builder /src/ahmedovac-opspulse-live-panel/dist /var/lib/grafana/plugins/ahmedovac-opspulse-live-panel
COPY --from=node-builder /src/ahmedovac-opspulse-causal-panel/dist /var/lib/grafana/plugins/ahmedovac-opspulse-causal-panel

RUN chown -R 472:0 /var/lib/grafana/plugins
USER 472
