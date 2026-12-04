import { execFile } from 'child_process';
import util from 'util';
import { EventEmitter } from 'events';
import { Adb, AdbServerClient } from '@yume-chan/adb';
import { AdbServerNodeTcpConnector } from '@yume-chan/adb-server-node-tcp';
import { CONFIG } from '../config';
import { DeviceInfo, QuestModel } from '../types';
import { detectQuestModel, QUEST_CROP_PRESETS } from '../scrcpy/presets';
import { provisionQuestHeadset } from './questProvisioner';
import { DeviceFinder } from './deviceFinder';

const execFileAsync = util.promisify(execFile);

function parseEndpoint(target: string, defaultPort?: number): string | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(target.trim());
  if (!match) return null;
  const octets = match[1].split('.').map(Number);
  const port = match[2] ? Number(match[2]) : defaultPort;
  if (octets.some((octet) => octet > 255) || !port || port < 1 || port > 65535) return null;
  return `${octets.join('.')}:${port}`;
}

export class AdbManager extends EventEmitter {
  private client: AdbServerClient | null = null;
  private connector: AdbServerNodeTcpConnector | null = null;
  private connectedDevices: Map<string, { adb: Adb; info: DeviceInfo }> = new Map();
  private isTracking = false;
  private pollIntervalTimer: NodeJS.Timeout | null = null;
  private wirelessReconnectTimer: NodeJS.Timeout | null = null;
  private reconnectingWireless = false;
  private wirelessTargets = new Set<string>();
  private wirelessIntentRevision = 0;
  private manuallyDisconnected = new Map<string, number>();
  private wirelessOperations = new Map<string, Promise<unknown>>();
  private refreshPromise: Promise<DeviceInfo[]> | null = null;
  public deviceFinder: DeviceFinder;

  constructor() {
    super();
    this.deviceFinder = new DeviceFinder();

    this.deviceFinder.on('device_found', async ({ ip, port }) => {
      await this.connectWirelessIp(`${ip}:${port}`, true);
    });
  }

  public async ensureAdbDaemon(): Promise<boolean> {
    try {
      console.log(`[AdbManager] Using ADB CLI path: "${CONFIG.ADB.CLI_PATH}"`);
      this.connector = new AdbServerNodeTcpConnector({
        host: CONFIG.ADB.HOST,
        port: CONFIG.ADB.PORT,
      });
      this.client = new AdbServerClient(this.connector);
      await this.client.getDevices();
      console.log(`[AdbManager] Connected to ADB daemon at ${CONFIG.ADB.HOST}:${CONFIG.ADB.PORT}`);
      return true;
    } catch (err: any) {
      console.log(`[AdbManager] ADB daemon not responding. Starting adb daemon via system 'adb start-server'...`);
      try {
        await execFileAsync(CONFIG.ADB.CLI_PATH, ['start-server'], { timeout: 10000 });
        await new Promise((r) => setTimeout(r, 800));
        this.connector = new AdbServerNodeTcpConnector({
          host: CONFIG.ADB.HOST,
          port: CONFIG.ADB.PORT,
        });
        this.client = new AdbServerClient(this.connector);
        await this.client.getDevices();
        console.log(`[AdbManager] ADB daemon started and connected successfully.`);
        return true;
      } catch (startErr: any) {
        console.warn(`[AdbManager] Could not start ADB daemon via CLI:`, startErr.message);
        return false;
      }
    }
  }

  public async startTracking(): Promise<void> {
    if (this.isTracking) return;
    this.isTracking = true;

    await this.ensureAdbDaemon();
    await this.refreshDevices();

    this.pollIntervalTimer = setInterval(async () => {
      await this.refreshDevices();
    }, CONFIG.ADB.DEVICE_POLL_INTERVAL_MS);

    this.wirelessReconnectTimer = setInterval(() => {
      void this.reconnectWirelessDevices();
    }, 10000);

    setTimeout(() => {
      this.deviceFinder.scanSubnet().catch(e => console.warn('[AdbManager] Initial scan note:', e.message));
    }, 1500);
  }

  public stopTracking(): void {
    this.isTracking = false;
    if (this.pollIntervalTimer) {
      clearInterval(this.pollIntervalTimer);
      this.pollIntervalTimer = null;
    }
    if (this.wirelessReconnectTimer) {
      clearInterval(this.wirelessReconnectTimer);
      this.wirelessReconnectTimer = null;
    }
  }

  private async reconnectWirelessDevices(): Promise<void> {
    if (this.reconnectingWireless) return;
    this.reconnectingWireless = true;
    try {
      for (const target of this.wirelessTargets) {
        if (!this.connectedDevices.has(target)) await this.connectWirelessIp(target, true);
      }
    } finally {
      this.reconnectingWireless = false;
    }
  }

  public async refreshDevices(): Promise<DeviceInfo[]> {
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = this.refreshDevicesNow().finally(() => { this.refreshPromise = null; });
    return this.refreshPromise;
  }

  private async refreshDevicesNow(): Promise<DeviceInfo[]> {
    if (!this.client) {
      const ready = await this.ensureAdbDaemon();
      if (!ready) return [];
    }

    try {
      const adbDevices = await this.client!.getDevices();
      const currentSerials = new Set<string>();

      for (const rawDevice of adbDevices) {
        const serial = String(rawDevice.serial);
        if (this.isDisconnectRequested(serial)) continue;
        currentSerials.add(serial);

        if (!this.connectedDevices.has(serial)) {
          try {
            console.log(`[AdbManager] 🔌 New ADB device detected: ${serial} (model: ${rawDevice.model || 'Unknown'})`);
            const transport = await this.client!.createTransport(rawDevice);
            const adb = new Adb(transport);

            const info = await this.queryDeviceDetails(adb, serial, rawDevice.model);
            if (this.isDisconnectRequested(serial)) continue;
            this.connectedDevices.set(serial, { adb, info });

            provisionQuestHeadset(adb, serial).catch(e => console.warn(e));

            this.emit('device_connected', info);
          } catch (connErr: any) {
            console.error(`[AdbManager] Error initializing device ${serial}:`, connErr.message);
          }
        }
      }

      for (const [serial, { info }] of this.connectedDevices.entries()) {
        if (!currentSerials.has(serial)) {
          console.log(`[AdbManager] ❌ Device disconnected: ${serial}`);
          this.connectedDevices.delete(serial);
          this.emit('device_disconnected', serial);
        }
      }
    } catch (err: any) {
      console.warn(`[AdbManager] Device poll error:`, err.message || err);
      // The ADB daemon can restart while the dashboard is open. Recreate the
      // connector on the next poll instead of keeping a dead TCP connection.
      this.client = null;
      this.connector = null;
      for (const serial of this.connectedDevices.keys()) {
        this.emit('device_disconnected', serial);
      }
      this.connectedDevices.clear();
    }

    return this.getDeviceList();
  }

  private queueWirelessOperation<T>(endpoint: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.wirelessOperations.get(endpoint) ?? Promise.resolve();
    const task = previous.catch(() => {}).then(operation).finally(() => {
      if (this.wirelessOperations.get(endpoint) === task) this.wirelessOperations.delete(endpoint);
    });
    this.wirelessOperations.set(endpoint, task);
    return task;
  }

  private async refreshAfterWirelessChange(): Promise<void> {
    // A poll already in flight may have read the device list before the command ran.
    await this.refreshPromise;
    await this.refreshDevices();
  }

  public async connectWirelessIp(target: string, automatic = false, intentRevision = this.wirelessIntentRevision): Promise<{ success: boolean; message: string }> {
    const formatted = parseEndpoint(target, CONFIG.ADB.AUTO_CONNECT_PORT);
    if (!formatted) return { success: false, message: 'Enter a valid IPv4 address and port, such as 192.168.1.101:5555.' };
    const disconnectedAt = this.manuallyDisconnected.get(formatted);
    if (!automatic && disconnectedAt !== undefined && disconnectedAt <= intentRevision) {
      this.manuallyDisconnected.delete(formatted);
    }

    return this.queueWirelessOperation(formatted, () => {
      if (this.manuallyDisconnected.has(formatted)) {
        return Promise.resolve({ success: false, message: `${formatted} was manually disconnected.` });
      }
      return this.connectWirelessEndpoint(formatted);
    });
  }

  private async connectWirelessEndpoint(formatted: string): Promise<{ success: boolean; message: string }> {
    console.log(`[AdbManager] Executing adb connect ${formatted}...`);
    try {
      // Use a timeout to prevent hanging indefinitely
      const { stdout } = await execFileAsync(CONFIG.ADB.CLI_PATH, ['connect', formatted], { timeout: 10000 });
      const output = stdout.trim();
      console.log(`[AdbManager] adb connect response: ${output}`);

      if (/^(?:already )?connected to\b/i.test(output)) {
        if (this.manuallyDisconnected.has(formatted)) {
          return { success: false, message: `${formatted} was manually disconnected.` };
        }
        this.wirelessTargets.add(formatted);
        await this.refreshAfterWirelessChange();
        return { success: true, message: `Connected to ${formatted}` };
      }
      if (/10013|forbidden by its access permissions/i.test(output)) {
        return { success: false, message: `Windows blocked the connection to ${formatted} (10013). If a VPN is running, enable its LAN connections setting or disconnect the VPN, then retry. Keep the Quest and PC on the same Wi-Fi.` };
      }
      if (output.includes('refused') || output.includes('Connection refused')) {
        return {
          success: false,
          message: `Connection refused by ${formatted}. Make sure: (1) Developer Mode is ON in Quest settings, (2) Wireless debugging is enabled or you ran "adb tcpip 5555" while connected via USB, (3) Quest and PC are on the same Wi-Fi network.`
        };
      }
      if (output.includes('unable to connect') || output.includes('failed to connect')) {
        return {
          success: false,
          message: `Unable to connect to ${formatted}. The device may be unreachable. Check that the IP address is correct and the Quest is powered on.`
        };
      }
      return { success: false, message: `Unexpected ADB response: ${output}` };
    } catch (err: any) {
      console.error(`[AdbManager] Error connecting to ${formatted}:`, err.message);
      const msg = err.message || 'Unknown error';
      if (/10013|forbidden by its access permissions/i.test(msg)) {
        return { success: false, message: `Windows blocked the connection to ${formatted} (10013). If a VPN is running, enable its LAN connections setting or disconnect the VPN, then retry. Keep the Quest and PC on the same Wi-Fi.` };
      }
      if (msg.includes('timed out')) {
        return { success: false, message: msg };
      }
      if (msg.includes('not recognized') || msg.includes('not found') || msg.includes('is not recognized')) {
        return { success: false, message: `ADB is not installed or not found in PATH. Please install Android platform-tools and ensure adb.exe is accessible.` };
      }
      return { success: false, message: `Connection failed: ${msg}` };
    }
  }

  public async pairWireless(pairEndpoint: string, code: string, connectEndpoint: string): Promise<{ success: boolean; message: string }> {
    const intentRevision = this.wirelessIntentRevision;
    const pairingTarget = parseEndpoint(pairEndpoint);
    const deviceTarget = parseEndpoint(connectEndpoint);
    if (!pairingTarget || !deviceTarget || !/^\d{6}$/.test(code.trim())) {
      return { success: false, message: 'Enter both IP:PORT values and the six-digit pairing code shown in the headset.' };
    }
    try {
      const { stdout, stderr } = await execFileAsync(CONFIG.ADB.CLI_PATH, ['pair', pairingTarget, code.trim()], { timeout: 15000 });
      const output = `${stdout} ${stderr}`;
      if (!/successfully paired/i.test(output)) return { success: false, message: output.trim() || 'ADB pairing failed.' };
      return await this.connectWirelessIp(deviceTarget, false, intentRevision);
    } catch (err: any) {
      return { success: false, message: `ADB pairing failed: ${err.message}` };
    }
  }

  public async enableWireless(deviceId: string): Promise<{ success: boolean; message: string }> {
    const intentRevision = this.wirelessIntentRevision;
    const device = this.connectedDevices.get(deviceId);
    if (!device || device.info.isWireless) return { success: false, message: 'Connect a USB headset first, then choose Enable Wi-Fi for that headset.' };
    try {
      const { stdout: route } = await execFileAsync(CONFIG.ADB.CLI_PATH, ['-s', deviceId, 'shell', 'ip', 'route'], { timeout: 10000 });
      const ip = /\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(route)?.[1];
      if (!ip) return { success: false, message: 'Could not find the headset Wi-Fi IP. Connect it to Wi-Fi first.' };
      await execFileAsync(CONFIG.ADB.CLI_PATH, ['-s', deviceId, 'tcpip', String(CONFIG.ADB.AUTO_CONNECT_PORT)], { timeout: 10000 });
      let result = { success: false, message: 'Wireless ADB did not become ready.' };
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1500 + attempt * 1000));
        result = await this.connectWirelessIp(`${ip}:${CONFIG.ADB.AUTO_CONNECT_PORT}`, false, intentRevision);
        if (result.success) break;
      }
      return result.success
        ? { success: true, message: `Wi-Fi connected at ${ip}:${CONFIG.ADB.AUTO_CONNECT_PORT}. You can unplug this headset now.` }
        : result;
    } catch (err: any) {
      return { success: false, message: `Could not enable Wi-Fi ADB: ${err.message}` };
    }
  }

  public async disconnectDevice(deviceId: string): Promise<{ success: boolean; message: string }> {
    const wirelessEndpoint = parseEndpoint(deviceId, CONFIG.ADB.AUTO_CONNECT_PORT);
    const endpoint = wirelessEndpoint ?? deviceId;
    if (wirelessEndpoint) this.manuallyDisconnected.set(wirelessEndpoint, ++this.wirelessIntentRevision);
    this.wirelessTargets.delete(endpoint);
    return this.queueWirelessOperation(endpoint, () => this.disconnectEndpoint(endpoint));
  }

  public isDisconnectRequested(deviceId: string): boolean {
    return this.manuallyDisconnected.has(deviceId);
  }

  private async disconnectEndpoint(deviceId: string): Promise<{ success: boolean; message: string }> {
    console.log(`[AdbManager] Disconnecting device ${deviceId}...`);
    try {
      const { stdout } = await execFileAsync(CONFIG.ADB.CLI_PATH, ['disconnect', deviceId], { timeout: 10000 });
      await this.refreshAfterWirelessChange();
      return { success: true, message: stdout.trim() };
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  }

  private async queryDeviceDetails(adb: Adb, serial: string, hintModel?: string): Promise<DeviceInfo> {
    let rawModel = hintModel || 'Meta Quest';
    const isWireless = serial.includes(':');
    let ip: string | undefined = undefined;
    let port: number | undefined = undefined;

    if (isWireless) {
      const parts = serial.split(':');
      ip = parts[0];
      port = parseInt(parts[1], 10);
    }

    try {
      const process = await adb.subprocess.noneProtocol.spawn('getprop ro.product.model');
      const reader = process.output.getReader();
      const decoder = new TextDecoder();
      const { value } = await reader.read();
      if (value) {
        const str = decoder.decode(value).trim();
        if (str) rawModel = str;
      }
    } catch {
      // Fallback
    }

    const questType = detectQuestModel(rawModel);
    let displayName = rawModel.replace(/_/g, ' ');
    if (!displayName.toLowerCase().includes('meta') && displayName.toLowerCase().includes('quest')) {
      displayName = `Meta ${displayName}`;
    }

    const cropSettings = { ...QUEST_CROP_PRESETS[questType] };

    return {
      id: serial,
      ip,
      port,
      model: displayName,
      questType,
      manufacturer: 'Meta',
      androidVersion: '12',
      batteryLevel: 100,
      isWireless,
      status: 'connected',
      cropSettings,
      fps: CONFIG.SCRCPY.DEFAULT_MAX_FPS,
      bitrate: CONFIG.SCRCPY.DEFAULT_BITRATE,
      codec: CONFIG.SCRCPY.DEFAULT_CODEC,
    };
  }

  public getAdb(serial: string): Adb | undefined {
    return this.connectedDevices.get(serial)?.adb;
  }

  public getDevice(serial: string): DeviceInfo | undefined {
    return this.connectedDevices.get(serial)?.info;
  }

  public getDeviceList(): DeviceInfo[] {
    return Array.from(this.connectedDevices.values()).map(d => d.info);
  }
}
