import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Download, Smartphone, Wifi, X } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { NetworkInfo } from "../lib/types";

export const MobileInstallModal: React.FC = () => {
  const { isMobileModalOpen, setMobileModalOpen, canInstallPwa, triggerPwaInstall, pushToast } = useApp();
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isMobileModalOpen) return;
    api
      .getNetworkInfo()
      .then(async (info) => {
        setNetwork(info);
        const target = info.lan_url;
        const url = await QRCode.toDataURL(target, {
          width: 220,
          margin: 2,
          color: { dark: "#09090b", light: "#ffffff" },
        });
        setQrDataUrl(url);
      })
      .catch(() => null);
  }, [isMobileModalOpen]);

  if (!isMobileModalOpen) return null;

  const copyUrl = async () => {
    if (!network) return;
    await navigator.clipboard.writeText(network.lan_url);
    setCopied(true);
    pushToast("success", "URL LAN berhasil disalin.");
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-white">Install di iOS & Android</h2>
              <p className="text-xs text-zinc-400">Mendukung pemutaran audio di belakang layar & kontrol Lock Screen</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileModalOpen(false)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {canInstallPwa && (
            <button
              type="button"
              onClick={async () => {
                const ok = await triggerPwaInstall();
                if (ok) {
                  pushToast("success", "Aplikasi sedang dipasang ke perangkat Anda.");
                  setMobileModalOpen(false);
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-200 text-xs font-semibold text-zinc-950 flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Install Aplikasi ke Perangkat Ini Sekarang
            </button>
          )}

          {network && (
            <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 flex flex-col sm:flex-row items-center gap-4">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Code LAN"
                  className="w-36 h-36 rounded-xl bg-white p-1.5 shrink-0"
                />
              ) : null}
              <div className="space-y-2 min-w-0 flex-1 text-center sm:text-left">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                  <Wifi className="w-3.5 h-3.5" />
                  Scan QR dari HP (Wi-Fi yang sama)
                </div>
                <div className="text-xs font-mono text-white bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 break-all">
                  {network.lan_url}
                </div>
                <button
                  type="button"
                  onClick={() => void copyUrl()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Tersalin" : "Salin URL LAN"}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-3.5 space-y-1.5">
              <div className="font-semibold text-white">Cara Install di iPhone / iPad (iOS)</div>
              <ol className="list-decimal list-inside space-y-1 text-zinc-400">
                <li>Buka URL LAN di atas menggunakan <strong>Safari</strong>.</li>
                <li>Ketuk ikon <strong>Share</strong> (kotak dengan panah ke atas).</li>
                <li>Pilih <strong>Add to Home Screen</strong> lalu ketuk <strong>Add</strong>.</li>
              </ol>
            </div>

            <div className="rounded-xl bg-zinc-900/60 border border-zinc-800 p-3.5 space-y-1.5">
              <div className="font-semibold text-white">Cara Install di Android</div>
              <ol className="list-decimal list-inside space-y-1 text-zinc-400">
                <li>Buka URL LAN di atas menggunakan <strong>Chrome</strong>.</li>
                <li>Ketuk menu <strong>⋮</strong> di pojok kanan atas.</li>
                <li>Pilih <strong>Add to Home screen / Install app</strong>.</li>
              </ol>
            </div>
          </div>

          <div className="rounded-xl bg-zinc-900/40 border border-zinc-800/80 p-3 text-[11px] text-zinc-400 space-y-1">
            <strong className="text-zinc-200 block">Tips Berjalan di Belakang Layar (Background):</strong>
            <span>
              • <strong>Download Antrean</strong>: Tetap berjalan di server PC meski HP dikunci atau aplikasi ditutup.<br />
              • <strong>Putar Lagu</strong>: Mendukung Media Session API sehingga musik tetap berjalan saat layar HP dikunci atau pindah aplikasi, lengkap dengan kontrol Play/Pause/Next di Lock Screen.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
