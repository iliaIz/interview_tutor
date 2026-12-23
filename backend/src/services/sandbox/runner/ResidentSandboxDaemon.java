package com.assessment.sandbox;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * High-performance Hot Resident JVM Sandbox Daemon.
 * Keeps Java 21 compiler, JIT compiler, and classloader warm in memory.
 * Spec 80 §5: optional build id + owned PID file, and additive daemonInfo operation.
 * Legacy invocation `[port]` remains valid (daemonInfo.buildId = null).
 */
public class ResidentSandboxDaemon {
    public static final int DEFAULT_PORT = 8099;
    private static final AtomicInteger executionCount = new AtomicInteger(0);

    public static void main(String[] args) {
        int port = DEFAULT_PORT;
        String buildId = envOrNull("SANDBOX_BUILD_ID");
        String pidFilePath = envOrNull("SANDBOX_PID_FILE");
        boolean portSet = false;
        for (int i = 0; i < args.length; i++) {
            String arg = args[i];
            if ("--build-id".equals(arg) && i + 1 < args.length) {
                buildId = args[++i];
            } else if ("--pid-file".equals(arg) && i + 1 < args.length) {
                pidFilePath = args[++i];
            } else if ("--port".equals(arg) && i + 1 < args.length) {
                try {
                    port = Integer.parseInt(args[++i]);
                    portSet = true;
                } catch (NumberFormatException ignored) {}
            } else if (!portSet) {
                try {
                    port = Integer.parseInt(arg);
                    portSet = true;
                } catch (NumberFormatException ignored) {}
            }
        }
        if (buildId != null && buildId.trim().isEmpty()) buildId = null;
        if (pidFilePath != null && pidFilePath.trim().isEmpty()) pidFilePath = null;

        final int listenPort = port;
        final String finalBuildId = buildId;
        final String finalPidFile = pidFilePath;
        final long selfPid = ProcessHandle.current().pid();
        final String startedAt = Instant.now().toString();

        System.out.println("[DAEMON] Starting Resident JVM Sandbox Daemon on port " + listenPort + "...");

        // Pre-warm JavaCompiler and standard classes
        try {
            CompilerService.execute("{\"files\":[{\"path\":\"src/main/java/Warmup.java\",\"content\":\"public class Warmup {}\"}]}");
            System.out.println("[DAEMON] Warmup compilation completed successfully.");
        } catch (Throwable t) {
            System.err.println("[DAEMON] Warmup warning: " + t.getMessage());
        }

        ExecutorService pool = Executors.newFixedThreadPool(16);

        String host = System.getenv("SANDBOX_BIND_HOST");
        if (host == null || host.trim().isEmpty()) {
            host = System.getProperty("sandbox.bind.host", "0.0.0.0");
        }

        try (ServerSocket serverSocket = new ServerSocket(listenPort, 50, InetAddress.getByName(host))) {
            writePidFile(finalPidFile, selfPid, listenPort, finalBuildId, startedAt);
            Runtime.getRuntime().addShutdownHook(new Thread(() -> deletePidFile(finalPidFile, selfPid)));
            System.out.println("[DAEMON_READY] Listening on " + host + ":" + listenPort + " buildId=" + finalBuildId);
            System.out.flush();

            while (!serverSocket.isClosed()) {
                try {
                    Socket clientSocket = serverSocket.accept();
                    pool.submit(() -> handleClient(clientSocket, finalBuildId, selfPid, listenPort));
                } catch (IOException e) {
                    if (serverSocket.isClosed()) break;
                }
            }
        } catch (IOException e) {
            System.err.println("[DAEMON] Fatal server socket error: " + e.getMessage());
        } finally {
            deletePidFile(finalPidFile, selfPid);
            pool.shutdown();
        }
    }

    private static String envOrNull(String key) {
        String value = System.getenv(key);
        return value == null || value.trim().isEmpty() ? null : value;
    }

    private static String daemonInfoJson(String buildId, long pid, int port) {
        String encodedBuildId = buildId == null ? "null" : "\"" + SandboxJsonCodec.escapeJson(buildId) + "\"";
        return "{\"ok\":true,\"buildId\":" + encodedBuildId + ",\"pid\":" + pid + ",\"port\":" + port + "}";
    }

    private static void writePidFile(String pidFilePath, long pid, int port, String buildId, String startedAt) {
        if (pidFilePath == null) return;
        try {
            Path target = Paths.get(pidFilePath);
            Path parent = target.getParent();
            if (parent != null) Files.createDirectories(parent);
            String encodedBuildId = buildId == null ? "null" : "\"" + SandboxJsonCodec.escapeJson(buildId) + "\"";
            String json = "{\"pid\":" + pid + ",\"port\":" + port + ",\"buildId\":" + encodedBuildId
                + ",\"startedAt\":\"" + SandboxJsonCodec.escapeJson(startedAt) + "\"}";
            Path temp = Paths.get(pidFilePath + ".tmp-" + pid);
            Files.writeString(temp, json, StandardCharsets.UTF_8);
            Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception e) {
            System.err.println("[DAEMON] Failed to write PID file: " + e.getMessage());
        }
    }

    private static void deletePidFile(String pidFilePath, long pid) {
        if (pidFilePath == null) return;
        try {
            Path target = Paths.get(pidFilePath);
            if (!Files.exists(target)) return;
            String content = Files.readString(target, StandardCharsets.UTF_8);
            if (content.contains("\"pid\":" + pid)) {
                Files.deleteIfExists(target);
            }
        } catch (Exception ignored) {}
    }

    private static void handleClient(Socket socket, String buildId, long pid, int port) {
        try (
            socket;
            DataInputStream in = new DataInputStream(new BufferedInputStream(socket.getInputStream()));
            DataOutputStream out = new DataOutputStream(new BufferedOutputStream(socket.getOutputStream()))
        ) {
            socket.setSoTimeout(10000); // 10s socket timeout

            int length = in.readInt();
            if (length <= 0 || length > 20 * 1024 * 1024) { // Max 20MB payload
                return;
            }

            byte[] buffer = new byte[length];
            in.readFully(buffer);
            String requestJson = new String(buffer, StandardCharsets.UTF_8);

            String responseJson;
            try {
                String operation = SandboxJsonCodec.extractTopLevelString(requestJson, "operation");
                if ("daemonInfo".equals(operation)) {
                    responseJson = daemonInfoJson(buildId, pid, port);
                } else {
                    responseJson = CompilerService.execute(requestJson);
                }
            } catch (Throwable t) {
                String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
                responseJson = "{\"isCompilable\":false,\"error\":\"" + SandboxJsonCodec.escapeJson(msg) + "\"}";
            }

            byte[] responseBytes = responseJson.getBytes(StandardCharsets.UTF_8);
            out.writeInt(responseBytes.length);
            out.write(responseBytes);
            out.flush();

            if (!"daemonInfo".equals(SandboxJsonCodec.extractTopLevelString(requestJson, "operation"))) {
                int count = executionCount.incrementAndGet();
                if (count % 200 == 0) {
                    System.gc();
                }
            }
        } catch (IOException ignored) {
        }
    }
}
