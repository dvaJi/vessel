# Vessel binary image. Multi-stage:
#   build   - pinned Blood 0.0.23 toolchain (SHA-256 verified) + Clang, compiles the native binary
#   runtime - minimal Ubuntu 24.04 with the vessel binary, curl (readiness probes), age (secrets),
#             the OpenSSH client (panel) and CA roots
#
# Build: docker build -t vessel:local .
# Use:   docker run --rm vessel:local help
#        docker run --rm -v vessel-data:/var/lib/vessel vessel:local status
# The runtime image is sufficient for the CLI and (with a mounted data volume) the daemon
# control plane. To execute deployments from inside the container you additionally need the
# Docker CLI/Compose and access to the Docker socket; running the binary directly on the host
# is recommended for daemons (see docs/deployment.md).

# ---------- build stage ----------
FROM ubuntu:24.04 AS build

ARG BLOOD_VERSION=0.0.23
ARG TARGETARCH

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates clang curl git lld \
    && rm -rf /var/lib/apt/lists/*

# Install the pinned Blood toolchain, verifying SHA-256 before extracting.
RUN set -eux; \
    case "${TARGETARCH}" in \
      amd64) arch="x86_64"; sha="22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a" ;; \
      arm64) arch="arm64"; sha="d91624e00ac7560d213b17b6e0e44bd147710971a15a4fbd6985bf6efb506d7e" ;; \
      *) echo "unsupported TARGETARCH=${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    url="https://github.com/anomalyco/blood/releases/download/v${BLOOD_VERSION}/blood-${BLOOD_VERSION}-linux-${arch}.tar.gz"; \
    curl -fsSL "$url" -o /tmp/blood.tar.gz; \
    echo "${sha}  /tmp/blood.tar.gz" | sha256sum -c -; \
    mkdir -p /opt/blood; \
    tar -xzf /tmp/blood.tar.gz -C /opt/blood; \
    rm -f /tmp/blood.tar.gz; \
    ln -s /opt/blood/blood /usr/local/bin/blood; \
    blood --version

WORKDIR /src
COPY . .

# package.lock is platform-specific (relock per platform in practice), so relock for the
# build platform, fetch dependencies, then type-check and build the native binary.
RUN blood pkg lock \
    && blood pkg fetch \
    && blood check \
    && blood build vessel.main -o /out/vessel

# ---------- runtime stage ----------
FROM ubuntu:24.04 AS runtime

ARG VERSION=dev

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends age ca-certificates curl openssh-client \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --home-dir /var/lib/vessel --shell /usr/sbin/nologin vessel

COPY --from=build /out/vessel /usr/local/bin/vessel

LABEL org.opencontainers.image.title="Vessel" \
      org.opencontainers.image.description="Agent-native self-hosted deployment platform (Blood MVP)" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"

USER vessel
WORKDIR /var/lib/vessel
ENTRYPOINT ["vessel"]
