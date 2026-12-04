# CADT NGEP VR Multi-Headset Casting Web Platform 🥽📡

An ultra-low-latency (<50ms) Meta Quest multi-headset web streaming and voice platform built for **CADT Next-Gen Education Project (NGEP)**. Supports **Meta Quest 2, Quest 3, Quest 3S, and Quest Pro** with hardware-accelerated WebCodecs decoding, dynamic multi-VR layouts, and **real-time audio & voice casting with toggle support**.

![CADT VR Logo](asset/CADT-Masterbrand-Logos-Navy_CADT-Lockup-2-Khmer-English.png)

---

## ⚡ Quick Start

### 1. Launch Platform
Run both backend server and frontend client concurrently with a single command:

```bash
cd casting_CADT_NGEP_VR
npm start
```

- **Web Application Interface**: [http://localhost:5174](http://localhost:5174)
- **Backend API & WebSockets**: [http://localhost:8082](http://localhost:8082)

For a showcase, stop `npm start` and run `npm run showcase`. This builds the client once and serves the dashboard and WebSockets together at [http://localhost:8082](http://localhost:8082), without the Vite development proxy.

The operator dashboard and development proxy listen on localhost by default. For remote operator access, set `HOST` and `OPERATOR_PASSWORD`, run the production build, and serve the operator port through an HTTPS reverse proxy that preserves the original Host header. Sign in as `operator` with the configured password. Share the separate watch-only port with viewers.

### Share the live Quest view with your team

One Quest stream can be watched on multiple laptops or tablets at once. The operator dashboard stays on the casting PC at `http://localhost:8082`. A separate watch-only server listens on `127.0.0.1:8083`; its browser interface has no device controls, and the server rejects control messages and write API requests on that port.

1. On the casting PC, keep the Quest connected to ADB and run the production server. In PowerShell:

   ```powershell
   $env:HOST = '127.0.0.1'
   npm.cmd run showcase
   ```

2. Verify the Quest plays at `http://localhost:8082` on the casting PC. The local watch view is `http://127.0.0.1:8083/watch`.
3. Install the Windows `cloudflared` executable from the [official Cloudflare download page](https://developers.cloudflare.com/tunnel/downloads/). In a **second** PowerShell window, run the executable from its download directory:

   ```powershell
   .\cloudflared.exe tunnel --url http://127.0.0.1:8083
   ```

4. Cloudflare prints a temporary `https://...trycloudflare.com` URL. Append `/watch` and send that HTTPS link to your team. Each person opens it in a recent Chrome or Edge browser and selects a Quest view. Keep the casting PC, `npm run showcase`, and `cloudflared` running.

The HTTPS link is necessary because the tablet video decoder uses WebCodecs. Do not tunnel port `8082`: it is the operator dashboard. Anyone who has the temporary watch link can view the cast, so share it only with your team. Cloudflare Quick Tunnels are for testing and short demonstrations; use a named tunnel with access control for a persistent private deployment. Each additional viewer uses network bandwidth from the casting PC, so test the number of simultaneous viewers before the showcase. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/), [WebSocket support](https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/)

### Live Quest showcase setup

1. Install this project's dependencies with `npm install`, then run `npm start` from this folder.
2. Connect the Quest by USB, enable Developer Mode and USB debugging, and accept the headset's authorization prompt. Check that `adb devices -l` shows it with status `device` (not `unauthorized`). The backend uses the ADB executable configured by `ADB_PATH`, or the Unity Android SDK when present.
3. Open `http://localhost:5174`. The headset should appear automatically. If using Wi-Fi, run `adb tcpip 5555` while USB is connected, unplug it, then use **Connect IP** with the Quest's IP address. Both devices must be on the same network.
4. Keep the headset awake and the VR app open. Video defaults to H.264 with audio off for the most reliable first connection; turn on audio only after video is working.

### Several headsets over Wi-Fi

Connect each Quest to the same Wi-Fi network as the casting PC. Each headset gets its own ADB connection, scrcpy session, and tile in the dashboard. Repeat either setup below for each headset; the USB cable is not needed while casting.

- **USB setup once per headset:** Connect one Quest by USB and accept the debugging prompt. In **Device & Audio Manager**, press **Use Wi-Fi** on that headset. Wait for the Wi-Fi connection message, then unplug it. Repeat for the next headset. The same sequence can also be done with `adb -s SERIAL tcpip 5555` followed by **Connect IP**.
- **No USB, if the headset offers Wireless debugging:** In the headset, open **Settings → System → Developer → Wireless debugging → Pair with pairing code**. In the dashboard, choose **Connect VR Headset → Pair without USB**. Enter the *pairing* IP:PORT and six-digit code, plus the separate *device connection* IP:PORT shown on the Wireless debugging screen. Repeat for each Quest. Pairing and connection ports are different; do not use `5555` unless the headset explicitly shows it as the connection port.

The subnet scanner looks for the USB-initiated ADB port `5555`. Pairing-code connections with dynamic ports must use **Pair without USB** or **Connect IP**. The backend retries a lost wireless connection while it remains running. For several headsets, the default capture limit is 5 Mbps and 60 FPS per headset; set `SCRCPY_BITRATE` or `SCRCPY_FPS` before starting the server if your Wi-Fi needs a lower rate. Actual FPS depends on scene motion, the Quest encoder, Wi-Fi, and browser decoding.

On this Windows workstation, ADB is installed with Unity rather than on `PATH`. Use PowerShell:

```powershell
$adbExe = 'C:\Program Files\Unity\Hub\Editor\6000.3.8f1\Editor\Data\PlaybackEngines\AndroidPlayer\SDK\platform-tools\adb.exe'
& $adbExe devices -l
# For Wi-Fi casting, while the USB cable is still connected:
& $adbExe tcpip 5555
```

The Quest capture binary in `toolkit/scrcpyServer-v3.3.4-rom1v` comes from the [SIMPLE WebPlatform reference](https://github.com/oudommeng/simple.webplatform_with_gama.cadt) and is paired with scrcpy 3.3.4 protocol options.

If the screen is blank, check `http://localhost:8082/api/devices` and `/api/streams`. A missing device points to ADB authorization or connectivity; a device without a stream points to a scrcpy startup error in the backend terminal. The **Demo Mode** tiles are simulated and do not show the wearer’s view.

---

## 🔊 Voice & Audio Streaming (With True / False Toggle)

The system supports streaming headset audio and player voice directly to the browser via **scrcpy Opus / WebCodecs AudioDecoder**:

### 1. Web UI Toggle
- **Header Bar**: Quick toggle button `Voice/Audio: ON` or `Voice/Audio: OFF`.
- **Device Manager Drawer**: Toggle switch (`true`/`false`) plus source selector:
  - `Game / System`: In-game sound effects, spatial audio, and system sounds.
  - `Player Voice`: Direct Quest microphone input (captures student/player voice).
- **Per-Tile Audio Control**: Mute/unmute individual headset sound from each video tile HUD.

### 2. Configuration (`server/src/config.ts`)
```typescript
AUDIO: {
  ENABLED: false,                   // Set AUDIO_ENABLED=true after video is working
  CODEC: 'opus',                    // 'opus' | 'raw' | 'aac'
  BITRATE: 128000,                  // 128 kbps
  SOURCE: 'output',                 // 'output' (game audio) | 'mic' (player voice)
}
```

### 3. REST API Toggle
```bash
# Toggle Audio OFF
curl -X POST http://localhost:8082/api/audio/toggle -H "Content-Type: application/json" -d '{"enabled": false}'

# Toggle Audio ON (Player Voice Microphone)
curl -X POST http://localhost:8082/api/audio/toggle -H "Content-Type: application/json" -d '{"enabled": true, "source": "mic"}'
```

---

## 🛠️ Bugs & Errors Fixed in this Release

1. **WebCodecs SPS/PPS Packet Crash**: Prevented raw SPS/PPS configuration packets (`0x00`) from being passed to `VideoDecoder.decode()`, routing them instead to configure/reconfigure the decoder.
2. **VideoFrame Lifecycle Race Condition**: Eliminated `createImageBitmap()` race condition with synchronous `videoFrame.close()`. Video frames are now rendered directly to canvas context before being safely closed.
3. **Screenshot / Snapshot Failure**: Fixed `canvas.toDataURL()` crash after `transferControlToOffscreen()` by delegating image capture to the worker via `OffscreenCanvas.convertToBlob()`.
4. **OffscreenCanvas React Re-mount Crash**: Guarded `canvas.transferControlToOffscreen()` so it is never called twice on the same DOM element during React StrictMode re-renders.
5. **Fullscreen Stream Duplication**: Replaced redundant second WebSocket and second hardware decoder in modal with zero-overhead native browser Fullscreen API.
6. **Delta Frame Artifact Smears**: Improved backpressure dropping so that dropped delta frames trigger an immediate keyframe wait, eliminating 10-second green/gray smearing artifacts.
7. **Subnet Auto-Detection**: Dynamic subnet calculation using interface netmasks instead of hardcoded `/24`, allowing casting across diverse school/campus subnets.
8. **Automatic ADB Path Resolution**: Auto-locates `adb.exe` across known paths (including Unity Android SDK `platform-tools`) even if not registered in system `PATH`.
9. **Proximity Sensor Standby**: Configured Quest power manager broadcast (`com.oculus.vrpowermanager.prox_close`) so headset displays stay active while on tables or desks.
10. **Platform-Native Build Binaries**: Configured Windows-native `esbuild` and `rollup` binaries for seamless compilation on Windows 10/11.

---

## 🚀 Key Features

1. **Adaptive Dynamic Multi-VR Layout**:
   - **0 Headsets**: Sleek empty state with subnet scanning, developer setup guide, and manual IP input.
   - **1 Headset**: Automatically scales to an expansive showcase stream.
   - **2 Headsets**: Side-by-side 50/50 dual-player view.
   - **3+ Headsets**: Optimal NxM responsive grid preserving Quest single-eye aspect ratio (`1482:1570`).

2. **Ultra-Low Latency Hardware Decoding**:
   - Hardware-accelerated WebCodecs API (`VideoDecoder` + `AudioDecoder`) running in Web Workers.
   - Dynamic codec negotiation: Starts at **H.265 (HEVC)** with automatic fallback to **H.264 (AVC)**.

3. **Quest Crop Profiles**:
   - **Meta Quest 3**: `1482:1570:300:250`, Angle `23°`
   - **Meta Quest 3S**: `1482:1570:170:150`
   - **Meta Quest 2**: `1440:1584:0:0`
   - **Meta Quest Pro**: `1482:1570:200:200`
   - Quest crop presets can be changed from the dashboard for each headset.

4. **Built-in VR Stream Simulator**:
   - Click "Demo Mode" or "Start Demo" in the web UI to test with simulated Quest headsets with real-time 3D viewport rendering and telemetry (Yaw/Pitch/Roll/Battery/FPS).

---

## 📖 Connecting Meta Quest Headsets

1. Enable **Developer Mode** in the Meta Quest mobile app (Settings > Devices > Developer Mode).
2. Connect Quest to your PC via USB cable once.
3. In a terminal, enable wireless debugging:
   ```bash
   adb tcpip 5555
   ```
4. Unplug USB cable.
5. In the web application, click **"Scan Subnet for Quests"** or **"Connect IP"** and enter your Quest IP.
6. Put on the headset and click **"Always allow from this computer"** when prompted.
