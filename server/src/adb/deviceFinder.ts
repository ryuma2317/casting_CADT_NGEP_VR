import os from 'os';
import evilscan from 'evilscan';
import { EventEmitter } from 'events';
import { CONFIG } from '../config';

export interface ScanResult {
  ip: string;
  port: number;
  status: string;
}

export class DeviceFinder extends EventEmitter {
  private isScanning = false;

  constructor() {
    super();
  }

  /**
   * Get list of candidate IPv4 subnets using interface netmask (supports /16, /20, /22, /24)
   */
  public getLocalSubnets(): string[] {
    const interfaces = os.networkInterfaces();
    const subnets: string[] = [];

    for (const [name, nets] of Object.entries(interfaces)) {
      if (!nets) continue;
      for (const net of nets) {
        if (net.internal || net.family !== 'IPv4') continue;

        const ipParts = net.address.split('.').map(Number);
        const maskParts = (net.netmask || '255.255.255.0').split('.').map(Number);

        if (ipParts.length === 4 && maskParts.length === 4) {
          // Calculate CIDR prefix
          let cidr = 0;
          for (const m of maskParts) {
            let b = m;
            while (b > 0) {
              cidr += b & 1;
              b >>= 1;
            }
          }

          // For scanning safety: if subnet is broader than /24 (like /16), limit scan to /24 block of the host IP
          if (cidr > 30) continue; // point-to-point and host-only adapters have no nearby headsets
          const effectiveCidr = Math.max(cidr, 24);
          const network = ipParts.map((part, index) => {
            const bits = Math.max(0, Math.min(8, effectiveCidr - index * 8));
            const mask = bits === 0 ? 0 : bits === 8 ? 255 : 256 - 2 ** (8 - bits);
            return part & mask;
          }).join('.');

          const subnet = `${network}/${effectiveCidr}`;
          if (!subnets.includes(subnet)) {
            subnets.push(subnet);
          }
        }
      }
    }

    return subnets;
  }

  /**
   * Scan network for Quest headsets with open wireless ADB port 5555
   */
  public async scanSubnet(targetSubnet?: string): Promise<string[]> {
    if (this.isScanning) {
      console.log('[DeviceFinder] Scan already in progress...');
      return [];
    }

    const subnets = targetSubnet ? [targetSubnet] : this.getLocalSubnets();
    if (subnets.length === 0) {
      console.warn('[DeviceFinder] No active local IPv4 subnets detected for scanning.');
      return [];
    }

    this.isScanning = true;
    this.emit('scan_start', { subnets });
    console.log(`[DeviceFinder] 🔍 Scanning subnets for Quest ADB (port ${CONFIG.ADB.AUTO_CONNECT_PORT}):`, subnets);

    const foundIps: string[] = [];

    for (const subnet of subnets) {
      try {
        const ips = await this.scanSingleSubnet(subnet);
        for (const ip of ips) {
          if (!foundIps.includes(ip)) {
            foundIps.push(ip);
          }
        }
      } catch (err: any) {
        console.error(`[DeviceFinder] Error scanning subnet ${subnet}:`, err.message);
      }
    }

    this.isScanning = false;
    this.emit('scan_complete', { foundIps });
    console.log(`[DeviceFinder] ✅ Scan finished. Discovered ${foundIps.length} device(s):`, foundIps);
    return foundIps;
  }

  private scanSingleSubnet(subnet: string): Promise<string[]> {
    return new Promise((resolve) => {
      const discovered: string[] = [];
      const options = {
        target: subnet,
        port: `${CONFIG.ADB.AUTO_CONNECT_PORT}`,
        status: 'O',
        banner: false,
        timeout: CONFIG.ADB.SCAN_SUBNET_TIMEOUT_MS,
      };

      try {
        const scanner = new evilscan(options);

        scanner.on('result', (data: ScanResult) => {
          if (data && data.status === 'open') {
            console.log(`[DeviceFinder] 🎯 Found Quest ADB endpoint: ${data.ip}:${data.port}`);
            discovered.push(data.ip);
            this.emit('device_found', { ip: data.ip, port: data.port });
          }
        });

        scanner.on('error', (err: any) => {
          console.warn(`[DeviceFinder] Scanner note on ${subnet}:`, err.message || err);
          resolve(discovered);
        });

        scanner.on('done', () => {
          resolve(discovered);
        });

        scanner.run();
      } catch (err: any) {
        console.warn(`[DeviceFinder] Scanner instantiation error on ${subnet}:`, err.message);
        resolve(discovered);
      }
    });
  }

  public get scanning(): boolean {
    return this.isScanning;
  }
}
