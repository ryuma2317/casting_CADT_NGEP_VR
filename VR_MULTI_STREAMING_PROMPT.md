# Specification & AI Prompt: Low-Latency Multi-VR (Meta Quest) Web Streaming System

This document provides a comprehensive technical blueprint and complete AI system prompt to build a real-time, ultra-low-latency multi-headset VR streaming platform (supporting **Meta Quest 2, Quest 3, Quest 3S, Quest Pro**) identical in architecture and technology stack to the `streamPlayerScreen` system.

---

## 1. System Architecture Overview

```mermaid
flowchart TB
    subgraph Headsets ["Meta Quest Headsets (Android OS)"]
        Q1["Quest Headset #1<br/>(192.168.1.101:5555)"]
        Q2["Quest Headset #2<br/>(192.168.1.102:5555)"]
        QN["Quest Headset #N<br/>(192.168.1.X:5555)"]
    end

    subgraph Backend ["Node.js / TypeScript Backend Server"]
        ADB_MGR["AdbManager & DeviceFinder<br/>(@yume-chan/adb)"]
        SCRCPY_SRV["ScrcpyServer<br/>(toolkit/scrcpyServer.jar)"]
        UWS["uWebSockets.js Server (:8082)<br/>Control Channel (/*)<br/>Data Channels (/stream/:ip)"]
    end

    subgraph Frontend ["React 18 + Vite Frontend Client"]
        VLM["VideoStreamManager<br/>(useVideoStreams + useVideoGrid)"]
        PSC["PlayerScreenCanvas Grid Tiles"]
        WORKER["Web Workers (scrcpyDecoder.ts)<br/>OffscreenCanvas + WebCodecs API + WebGL"]
    end

    Q1 -.->|Wireless ADB| ADB_MGR
    Q2 -.->|Wireless ADB| ADB_MGR
    QN -.->|Wireless ADB| ADB_MGR

    ADB_MGR -->|Push & Exec JAR| SCRCPY_SRV
    SCRCPY_SRV -->|H.264 / H.265 NAL Packets| UWS

    UWS -->|Codec Check & Stream List| VLM
    UWS -->|Base64 Data Stream /stream/:ip| VLM
    VLM --> PSC
    VLM -->|Transfer Stream & OffscreenCanvas| WORKER
```

---

## 2. Technology Stack

### Backend
- **Runtime**: Node.js (TypeScript with `tsx` or compiled ES Modules)
- **ADB Bridge**: `@yume-chan/adb`, `@yume-chan/adb-server-node-tcp`, `@yume-chan/stream-extra`
- **Scrcpy Integration**: `@yume-chan/adb-scrcpy`, `@yume-chan/scrcpy`, `toolkit/scrcpy-server.jar`
- **High Performance WebSocket**: `uWebSockets.js` (native C++ WebSockets with backpressure management)
- **Device Discovery & Network**: `evilscan` (subnet port scanner for port `5555`), Node `os.networkInterfaces`
- **Logging**: `@logtape/logtape`

### Frontend
- **Framework**: React 18 + TypeScript + Vite
- **Styling**: Tailwind CSS (dynamic grid layout, headset color coding)
- **Decoding Engine**: Browser native **WebCodecs API** (`VideoDecoder`), `OffscreenCanvas`, WebGL rendering via `@yume-chan/scrcpy-decoder-webcodecs`
- **Concurrency**: Dedicated HTML5 Web Worker per stream to offload H.264/H.265 decoding from UI thread
- **Routing**: `react-router-dom` (multi-view grid and single fullscreen player)

---

## 3. Core Technical Challenges & Solutions

### A. Quest Headset Geometry & Cropping
Quest headsets render dual eye buffers with specific aspect ratios and angles:
- **Quest 3**: Requires `scrcpy` crop `1482:1570:300:250` (or `1570:1482:300:250`) and angle `23` to provide a straight, centered single-eye view.
- **Quest 3S**: Requires crop `1482:1570:170:150` (or `1570:1482:170:150`).
- **Inverted Aspect Ratio Auto-Recovery**: If a Quest device reports portrait video dimensions (`width < height`), the backend detects this on stream launch, immediately terminates the session cleanly, and restarts it with a flipped crop.

### B. Hardware-Accelerated Decoding & Zero-Copy Rendering
- The main thread creates an HTML `<canvas>`, transfers ownership with `canvas.transferControlToOffscreen()`, and sends the `OffscreenCanvas` along with the `ReadableStream` to a Dedicated Web Worker.
- The Web Worker runs `WebCodecsVideoDecoder` with `WebGLVideoFrameRenderer`, decoding directly to the GPU without UI jank.

### C. Dynamic Codec Fallback (H.265 -> H.264)
- WebCodecs checks browser support for H.265 (`hev1.1.60.L153.B0.0.0.0.0.0`) and H.264 (`avc1.4D401E`).
- Browser sends supported codecs to backend via the control WebSocket (`/`).
- The backend starts optimistically with H.265 (higher quality at lower bitrate). If any client cannot decode H.265 (e.g. some Safari/Chromium Linux builds), the server performs a one-way downgrade to H.264 for all devices.

### D. Auto-Fitting Video Grid Layout
- `useVideoGrid` observes container dimensions with `ResizeObserver`.
- Tests column counts $1 \le c \le N$ to maximize the letterboxed tile area for Quest aspect ratio ($\approx 1570/1482$), computing optimal CSS grid templates dynamically.

---

## 4. Master AI Prompt to Build this Project

Copy and paste the following prompt into your AI coding assistant to generate the complete system:

```markdown
You are an expert full-stack real-time media systems engineer.
Build a production-ready, ultra-low-latency multi-VR headset web streaming application supporting Meta Quest 2, Quest 3, Quest 3S, and Quest Pro headsets.

### Technology Stack Requirements
- Backend: TypeScript, Node.js, uWebSockets.js (or high-throughput ws server), @yume-chan/adb, @yume-chan/adb-server-node-tcp, @yume-chan/adb-scrcpy, @yume-chan/scrcpy, evilscan.
- Frontend: React 18, TypeScript, Vite, Tailwind CSS, WebCodecs API (VideoDecoder), OffscreenCanvas, Web Workers, @yume-chan/scrcpy-decoder-webcodecs.

### Feature Specifications

1. Device Discovery & Wireless ADB Management (Backend)
   - Connect to local ADB server daemon (host: 127.0.0.1, port: 5037).
   - Implement DeviceFinder using evilscan to scan local subnet (e.g., 192.168.x.0/24) for open port 5555.
   - Automatically execute `adb connect <ip>:5555`.
   - Monitor device status with `trackDevices()`. Automatically reconnect if a device goes offline.
   - Provision Quest settings on connect (prevent sleep, stay awake on USB/wireless, screen_off_timeout 24h).

2. Scrcpy Streaming Service (Backend)
   - Push and start `scrcpy-server.jar` on connected Quest headsets.
   - Configure video stream: 30 FPS, 8 Mbps bitrate, videoCodec 'h265' (fallback 'h264').
   - Apply device-specific cropping and angle fixes:
     - Quest 3: crop 1482:1570:300:250, angle 23.
     - Quest 3S: crop 1482:1570:170:150.
     - Inverted Aspect Ratio Detection: Check metadata dimensions; if width < height, cleanly close and restart with flipped crop.
   - Stream raw NAL video packets (configuration frames and data frames with PTS) encoded as Base64 JSON over WebSockets.

3. uWebSockets Server Architecture (Backend)
   - Control Channel (/*):
     - On open, sends active stream list `{"type": "stream_list", "streamIds": [...]}`.
     - Receives browser codec capabilities `{"type": "codecVideo", "h264": true, "h265": true}`.
     - Dynamically downgrades stream to H.264 if any client lacks H.265.
     - Broadcasts `stream_available` and `stream_ended` events.
   - Per-Device Data Channel (/stream/:deviceIp):
     - Delivers sequenced configuration and video data frames.
     - Handles backpressure: drops video frames if client buffer exceeds threshold to eliminate latency and desync.

4. React UI & Video Grid Management (Frontend)
   - `useVideoStreams`: Manages control socket connection, codec negotiation, per-device data WebSockets, and maps device streams to HTMLCanvasElements.
   - `scrcpyDecoder.ts` (Web Worker): Receives transferred `OffscreenCanvas` and `ReadableStream<ScrcpyMediaStreamPacket>`, initializes `WebCodecsVideoDecoder` with `WebGLVideoFrameRenderer` (hardware accelerated).
   - `useVideoGrid`: Dynamically calculates optimal column/row layout using `ResizeObserver` to maximize tile size for Quest aspect ratio (1570/1482).
   - `PlayerScreenCanvas`: Renders video tile with IP-based colored border overlay, device label, and click-to-enlarge modal popup.
   - `StreamFullscreen`: Route for single fullscreen headset monitoring (/streamFullscreen?id=IP).

Please provide the complete folder structure, package.json dependencies, and all source code files with proper error handling and TypeScript types.
```
