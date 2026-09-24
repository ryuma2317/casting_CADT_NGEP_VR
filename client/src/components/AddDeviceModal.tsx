import React, { useState, useEffect } from 'react';
import { X, Plus, Glasses, Wifi, AlertCircle, CheckCircle2, XCircle } from 'lucide-react';

interface AddDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConnect: (targetIp: string) => Promise<{ success: boolean; message: string }>;
  onPair: (pairEndpoint: string, code: string, connectEndpoint: string) => Promise<{ success: boolean; message: string }>;
}

export const AddDeviceModal: React.FC<AddDeviceModalProps> = ({
  isOpen,
  onClose,
  onConnect,
  onPair,
}) => {
  const [ip, setIp] = useState('');
  const [pairMode, setPairMode] = useState(false);
  const [pairEndpoint, setPairEndpoint] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose, loading]);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setError('');
      setSuccess('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !ip.trim() || (pairMode && (!pairEndpoint.trim() || !pairCode.trim()))) return;

    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const result = pairMode
        ? await onPair(pairEndpoint.trim(), pairCode.trim(), ip.trim())
        : await onConnect(ip.trim());
      if (result.success) {
        setSuccess(result.message || 'Connected successfully!');
        // Auto-close after showing success
        setTimeout(() => {
          onClose();
          setIp('');
          setPairEndpoint('');
          setPairCode('');
          setSuccess('');
        }, 1500);
      } else {
        setError(result.message || 'Connection failed. Check the IP address and make sure wireless debugging is enabled on the Quest.');
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm" onClick={() => !loading && onClose()} />

      <div className="casting-dialog relative bg-white border border-[#a8d6dc] rounded-3xl max-w-md w-full p-6 shadow-2xl z-10 animate-fadeIn max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <Glasses className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Connect VR Headset</h3>
              <p className="text-xs text-slate-400">Enter your Meta Quest Wi-Fi IP address</p>
            </div>
          </div>
          <button
            onClick={() => !loading && onClose()}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800 mb-4 text-xs font-semibold">
          <button type="button" onClick={() => setPairMode(false)} className={`flex-1 rounded-lg py-2 ${!pairMode ? 'bg-cyan-600 text-white' : 'text-slate-400'}`}>Connect IP</button>
          <button type="button" onClick={() => setPairMode(true)} className={`flex-1 rounded-lg py-2 ${pairMode ? 'bg-cyan-600 text-white' : 'text-slate-400'}`}>Pair without USB</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {pairMode && (
            <>
              <p className="text-xs text-slate-400">In the headset, open Wireless debugging → Pair with pairing code. Enter its pairing address and six-digit code here. Use the separate device address for the connection below.</p>
              <input type="text" placeholder="Pairing IP:PORT (for example 192.168.1.101:37123)" value={pairEndpoint} onChange={(e) => setPairEndpoint(e.target.value)} disabled={loading} className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-500" />
              <input type="text" inputMode="numeric" autoComplete="off" placeholder="Six-digit pairing code" value={pairCode} onChange={(e) => setPairCode(e.target.value)} disabled={loading} className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-500" />
            </>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              {pairMode ? 'Wireless debugging device IP:PORT' : 'Headset IP Address or Endpoint'}
            </label>
            <div className="relative">
              <input
                type="text"
                autoFocus
                placeholder={pairMode ? '192.168.1.101:37521' : '192.168.1.101 or 192.168.1.101:5555'}
                value={ip}
                onChange={(e) => { setIp(e.target.value); setError(''); }}
                disabled={loading}
                className="w-full bg-slate-950 border border-slate-700 focus:border-cyan-400 rounded-xl px-4 py-2.5 text-sm font-mono text-white placeholder-slate-500 focus:outline-none transition-all disabled:opacity-50"
              />
              <div className="absolute right-3 top-3 text-slate-500">
                <Wifi className="w-4 h-4" />
              </div>
            </div>
          </div>

          {/* Success message */}
          {success && (
            <div className="flex items-start gap-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Error message */}
          {error && (
            <div className="flex items-start gap-2 bg-red-500/10 border border-red-500/30 rounded-xl p-3 text-xs text-red-300">
              <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!pairMode && <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs text-slate-400 space-y-1">
            <div className="flex items-center gap-1.5 text-cyan-400 font-semibold">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>How to connect your Quest:</span>
            </div>
            <p>1. Enable Developer Mode in the Meta Quest app on your phone.</p>
            <p>2. Connect the Quest to your PC via USB cable.</p>
            <p>3. While USB is connected, run <code className="text-cyan-300 bg-slate-800 px-1 rounded">adb tcpip 5555</code> or choose <strong>Use Wi-Fi</strong> in Devices & settings.</p>
            <p>4. Connect to the headset IP and wait for success before unplugging USB.</p>
            <p>5. Find Quest IP: Settings → Wi-Fi → Select network → scroll down.</p>
            <p>6. Enter the IP address above (port defaults to :5555).</p>
            <div className="mt-2 pt-2 border-t border-slate-800/80 text-slate-500">
              <p>💡 Or if using <strong>Wireless Debugging</strong>: use the IP:PORT shown in Quest Developer Settings (e.g. 192.168.1.101:37521).</p>
            </div>
          </div>}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => !loading && onClose()}
              disabled={loading}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs rounded-xl transition-all disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !ip.trim() || (pairMode && (!pairEndpoint.trim() || !pairCode.trim()))}
              className="px-5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-xl shadow-lg shadow-cyan-500/20 transition-all active:scale-95 flex items-center gap-2"
            >
              {loading ? (
                <>
                  <span className="inline-block w-3 h-3 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
                  Connecting...
                </>
              ) : (
                pairMode ? 'Pair & Connect' : 'Connect Headset'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
