import http from 'http';
import path from 'path';
import express from 'express';
import { CONFIG } from './config';
import { AdbManager } from './adb/adbManager';
import { VRStreamingServer } from './ws/wsServer';
import { OperatorAccess } from './operatorAccess';

async function bootstrap() {
  const app = express();
  const operatorAccess = new OperatorAccess();
  app.use(operatorAccess.middleware);
  app.use(express.json());

  // Serve static assets (e.g. logos)
  app.use('/asset', express.static(path.resolve(__dirname, '../../asset')));
  app.use('/public', express.static(path.resolve(__dirname, '../../client/public')));

  // Create HTTP Server
  const server = http.createServer(app);
  const viewerApp = express();
  const viewerServer = http.createServer(viewerApp);

  // Initialize ADB Manager
  const adbManager = new AdbManager();

  // Initialize WebSocket Streaming Server
  const streamingServer = new VRStreamingServer(server, adbManager, viewerServer, operatorAccess);

  // REST API Routes
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      uptime: process.uptime(),
      timestamp: Date.now(),
      activeStreams: streamingServer.getStreamList().length,
      connectedDevices: adbManager.getDeviceList().length,
      audioEnabled: streamingServer.getAudioEnabled(),
    });
  });

  app.get('/api/devices', (req, res) => {
    res.json(adbManager.getDeviceList());
  });

  app.get('/api/streams', (req, res) => {
    res.json(streamingServer.getStreamList());
  });

  // Audio Toggle API (true/false)
  app.post('/api/audio/toggle', async (req, res) => {
    const { enabled, source } = req.body || {};
    const newStatus = typeof enabled === 'boolean' ? enabled : !streamingServer.getAudioEnabled();
    if (source !== undefined && source !== 'output' && source !== 'mic') {
      return res.status(400).json({ success: false, message: 'Audio source must be output or mic.' });
    }
    const audioSource = source ?? streamingServer.getAudioSource();
    await streamingServer.setAudioEnabled(newStatus, audioSource);
    res.json({ success: true, audioEnabled: newStatus, source: audioSource });
  });

  app.get('/api/audio', (req, res) => {
    res.json({
      enabled: streamingServer.getAudioEnabled(),
      codec: CONFIG.AUDIO.CODEC,
      source: streamingServer.getAudioSource(),
    });
  });

  app.post('/api/scan', async (req, res) => {
    const { subnet } = req.body || {};
    try {
      const found = await adbManager.deviceFinder.scanSubnet(subnet);
      res.json({ success: true, found });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

  app.post('/api/connect', async (req, res) => {
    const { target } = req.body || {};
    if (typeof target !== 'string' || !target.trim()) {
      return res.status(400).json({ success: false, error: 'target IP is required' });
    }
    const result = await adbManager.connectWirelessIp(target);
    res.json(result);
  });

  app.post('/api/wireless/pair', async (req, res) => {
    const { pairEndpoint, code, connectEndpoint } = req.body || {};
    const result = await adbManager.pairWireless(String(pairEndpoint || ''), String(code || ''), String(connectEndpoint || ''));
    res.status(result.success ? 200 : 400).json(result);
  });

  app.post('/api/wireless/enable', async (req, res) => {
    const result = await adbManager.enableWireless(String(req.body?.deviceId || ''));
    res.status(result.success ? 200 : 400).json(result);
  });

  app.post('/api/disconnect', async (req, res) => {
    const { deviceId } = req.body || {};
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      return res.status(400).json({ success: false, error: 'deviceId is required' });
    }
    const result = await streamingServer.disconnectDevice(deviceId.trim());
    res.json(result);
  });

  app.post('/api/mock', async (req, res) => {
    const count = parseInt(req.body.count ?? '2', 10);
    await streamingServer.setMockStreams(count);
    res.json({ success: true, count, streams: streamingServer.getStreamList() });
  });

  // Serve client production build if present
  const clientDist = path.resolve(__dirname, '../../client/dist');
  viewerApp.get('/', (_req, res) => res.redirect('/watch'));
  viewerApp.get('/index.html', (_req, res) => res.redirect('/watch'));
  viewerApp.get('/api/health', (_req, res) => res.json({ status: 'ok', activeStreams: streamingServer.getStreamList().length }));
  viewerApp.use('/api', (_req, res) => res.sendStatus(403));
  viewerApp.use('/asset', express.static(path.resolve(__dirname, '../../asset')));
  viewerApp.use('/public', express.static(path.resolve(__dirname, '../../client/public')));
  viewerApp.use(express.static(clientDist, { index: false }));
  viewerApp.use((req, res, next) => {
    if (req.path !== '/watch') return res.redirect('/watch');
    res.sendFile(path.join(clientDist, 'index.html'), (err) => {
      if (err) next(err);
    });
  });
  app.use(express.static(clientDist));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/stream') || req.path.startsWith('/ws')) {
      return next();
    }
    const indexPath = path.join(clientDist, 'index.html');
    res.sendFile(indexPath, (err) => {
      if (err) next();
    });
  });

  // Start Server
  server.listen(CONFIG.PORT, CONFIG.HOST, () => {
    console.log(`
========================================================`);
    console.log(`🚀 CADT NGEP VR Multi-Headset Casting Backend Server Started!`);
    console.log(`🌐 Server URL: http://${CONFIG.HOST}:${CONFIG.PORT}`);
    console.log(`📡 WebSocket Control: ws://${CONFIG.HOST}:${CONFIG.PORT}/ws`);
    console.log(`📺 WebSocket Streams: ws://${CONFIG.HOST}:${CONFIG.PORT}/stream/:deviceId`);
    console.log(`🔊 Audio Forwarding: ${CONFIG.AUDIO.ENABLED ? 'ENABLED' : 'DISABLED'} (${CONFIG.AUDIO.CODEC}, source: ${CONFIG.AUDIO.SOURCE})`);
    console.log(`========================================================
`);

    // Start background ADB device tracking
    adbManager.startTracking().catch((err) => {
      console.warn('[Bootstrap] Initial ADB tracking start note:', err.message);
    });
  });
  viewerServer.listen(CONFIG.VIEWER_PORT, '127.0.0.1', () => {
    console.log(`[Viewer] Read-only audience link: http://127.0.0.1:${CONFIG.VIEWER_PORT}/watch`);
  });
}

bootstrap().catch((err) => {
  console.error('[Fatal] Backend bootstrap error:', err);
  process.exit(1);
});
