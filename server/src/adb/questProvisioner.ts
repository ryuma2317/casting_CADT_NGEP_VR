import { Adb } from '@yume-chan/adb';
import { CONFIG } from '../config';

/**
 * Execute a shell command on the Quest headset
 */
async function runShellCommand(adb: Adb, command: string): Promise<string> {
  try {
    const process = await adb.subprocess.noneProtocol.spawn(command);
    const reader = process.output.getReader();
    let text = '';
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) text += decoder.decode(value);
    }
    return text.trim();
  } catch (err: any) {
    try {
      const process = await adb.subprocess.shellProtocol.spawn(command);
      const reader = process.stdout.getReader();
      let text = '';
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) text += decoder.decode(value);
      }
      return text.trim();
    } catch {
      return '';
    }
  }
}

/**
 * Provision Meta Quest headset settings to prevent sleep, wifi drop, and screen off during casting.
 * Includes proximity sensor sleep bypass to keep streaming when headset is off user face!
 */
export async function provisionQuestHeadset(adb: Adb, deviceId: string): Promise<void> {
  if (!CONFIG.PROVISIONING.PREVENT_SLEEP) return;

  console.log(`[Provisioner] Applying VR casting optimizations to headset ${deviceId}...`);

  const commands = [
    `settings put global stay_on_while_plugged_in ${CONFIG.PROVISIONING.STAY_ON_PLUGGED_IN}`,
    `settings put system screen_off_timeout ${CONFIG.PROVISIONING.SCREEN_OFF_TIMEOUT}`,
    `settings put global wifi_sleep_policy 2`,
    `settings put global power_saving_mode 0`,
    // Keep display/compositor awake even when proximity sensor is un-covered
    `am broadcast -a com.oculus.vrpowermanager.prox_close`,
  ];

  for (const cmd of commands) {
    try {
      await runShellCommand(adb, cmd);
    } catch (e: any) {
      console.warn(`[Provisioner] Warning executing "${cmd}" on ${deviceId}:`, e.message);
    }
  }

  console.log(`[Provisioner] ✅ Headset ${deviceId} configured (sleep prevented, WiFi locked, proximity awake).`);
}
