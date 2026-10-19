FROM rust:1-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY db.sql ./db.sql
RUN cargo build --locked --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl sqlite3 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home matjari \
    && mkdir -p /data && chown matjari:matjari /data
COPY --from=build /app/target/release/matjari-api /usr/local/bin/matjari-api
USER matjari
WORKDIR /data
ENV DATABASE_PATH=/data/matjari.sqlite PORT=8080 ALLOW_REGISTRATION=false RUST_LOG=info
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD curl --fail --silent http://127.0.0.1:8080/api/health || exit 1
CMD ["matjari-api"]
