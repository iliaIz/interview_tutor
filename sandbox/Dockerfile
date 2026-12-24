# Isolated Java 21 Sandbox Daemon for Machine Coding Evaluation
# Build stage
FROM eclipse-temurin:21-jdk-alpine AS builder

WORKDIR /build

# Copy Java sources and stubs
COPY backend/src/services/sandbox/runner /build/runner
COPY backend/src/services/sandbox/realclasspath/s1 /build/s1-bridge-src

# Compile daemon and all stubs into /app/bin
RUN mkdir -p /app/bin && \
    find /build/runner -name "*.java" > /build/sources.txt && \
    javac -d /app/bin @/build/sources.txt

# Spec 79 T47: fetch pinned S1 jars (SHA-256 verified) and compile the S1 bridge offline bundle.
RUN mkdir -p /app/lib/real-classpath/s1 /app/s1-bridge && \
    tr -d '\r' < /build/s1-bridge-src/s1-jars.json > /app/lib/real-classpath/s1/s1-jars.lock.json && \
    grep -o '"fileName": "[^"]*"' /build/s1-bridge-src/s1-jars.json | sed 's/.*: "//;s/"$//' > /build/s1-files.txt && \
    grep -o '"sha256": "[^"]*"' /build/s1-bridge-src/s1-jars.json | sed 's/.*: "//;s/"$//' > /build/s1-shas.txt && \
    grep -o '"url": "[^"]*"' /build/s1-bridge-src/s1-jars.json | sed 's/.*: "//;s/"$//' > /build/s1-urls.txt && \
    paste -d ' ' /build/s1-files.txt /build/s1-shas.txt /build/s1-urls.txt > /build/s1-jars.tsv && \
    while read -r file sha url; do \
        wget -q -O "/app/lib/real-classpath/s1/$file" "$url" && \
        echo "$sha  /app/lib/real-classpath/s1/$file" | sha256sum -c - || exit 1; \
    done < /build/s1-jars.tsv && \
    find /build/s1-bridge-src -name "*.java" > /build/s1-bridge-sources.txt && \
    javac --release 21 -proc:none -parameters -Xlint:none -encoding UTF-8 \
        -d /app/s1-bridge \
        -classpath "/app/lib/real-classpath/s1/*" \
        @/build/s1-bridge-sources.txt

# Stage 2: Hardened unprivileged runner
FROM eclipse-temurin:21-jdk-alpine AS runner

WORKDIR /app

# Create unprivileged application user
RUN addgroup -S sandboxgroup && adduser -S sandboxuser -G sandboxgroup

# Copy compiled classes from builder
COPY --from=builder --chown=sandboxuser:sandboxgroup /app/bin /app/bin
COPY --from=builder --chown=sandboxuser:sandboxgroup /app/lib/real-classpath/s1 /app/lib/real-classpath/s1
COPY --from=builder --chown=sandboxuser:sandboxgroup /app/s1-bridge /app/s1-bridge

USER sandboxuser

ENV SANDBOX_BIND_HOST=0.0.0.0
ENV SANDBOX_PORT=8099

EXPOSE 8099

# Strict memory envelope for 2GB VPS: Serial GC, max 128MB heap
CMD ["java", "-Xms16m", "-Xmx128m", "-XX:+UseSerialGC", "-cp", "/app/bin", "com.assessment.sandbox.ResidentSandboxDaemon", "8099"]
