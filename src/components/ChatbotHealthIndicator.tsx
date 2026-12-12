import React, { useEffect, useState } from 'react';
import { MaruthamAutoRepairService } from '../services/MaruthamAutoRepairService';
import { ChatbotHealthState } from '../types/autoRepair';
import { ShieldCheck, AlertTriangle, RefreshCw, Activity, CheckCircle2, WifiOff } from 'lucide-react';

export const ChatbotHealthIndicator: React.FC = () => {
  const [health, setHealth] = useState<ChatbotHealthState>(MaruthamAutoRepairService.getHealthState());
  const [expanded, setExpanded] = useState(false);
  const [diagnosticMessage, setDiagnosticMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = MaruthamAutoRepairService.subscribe((newState) => {
      setHealth(newState);
    });
    return unsubscribe;
  }, []);

  const getStatusBadge = () => {
    switch (health.status) {
      case 'healthy':
        return {
          bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600 animate-pulse" />,
          label: 'AI System Healthy & Self-Healing Active',
        };
      case 'recovering':
        return {
          bg: 'bg-blue-50 text-blue-700 border-blue-200',
          icon: <RefreshCw className="w-4 h-4 text-blue-600 animate-spin" />,
          label: 'Auto-Repair Engine Reconnecting...',
        };
      case 'degraded':
        return {
          bg: 'bg-amber-50 text-amber-700 border-amber-200',
          icon: <AlertTriangle className="w-4 h-4 text-amber-600" />,
          label: 'Degraded Performance - Auto-Recovering',
        };
      case 'failed':
      case 'offline':
        return {
          bg: 'bg-rose-50 text-rose-700 border-rose-200',
          icon: <WifiOff className="w-4 h-4 text-rose-600" />,
          label: 'Connection Interrupted - Retrying',
        };
    }
  };

  const badge = getStatusBadge();

  if (health.status === 'healthy' && !expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        title="Marutham Auto-Repair Active"
        className="fixed bottom-4 right-4 z-50 flex items-center gap-2 px-3 py-1.5 bg-white/90 backdrop-blur border border-emerald-200 rounded-full shadow-lg text-xs font-medium text-emerald-800 hover:bg-emerald-50 transition-all"
      >
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
        </span>
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
        <span>AI Auto-Repair Active</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-50 w-80 bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-bottom-3">
      <div className="p-3 bg-slate-900 text-white flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold">Marutham Self-Healing Engine</span>
        </div>
        <button
          onClick={() => setExpanded(false)}
          className="text-slate-400 hover:text-white text-xs font-bold px-1.5 py-0.5 rounded"
        >
          ✕
        </button>
      </div>

      <div className="p-3.5 space-y-3 text-xs">
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${badge.bg}`}>
          {badge.icon}
          <span className="font-medium">{badge.label}</span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
          <div>
            <span className="block text-[10px] text-slate-400 uppercase font-semibold">Auto-Repair</span>
            <span className="font-semibold text-slate-800">{health.autoRepairEnabled ? 'Enabled (Active)' : 'Disabled'}</span>
          </div>
          <div>
            <span className="block text-[10px] text-slate-400 uppercase font-semibold">Failures</span>
            <span className="font-semibold text-slate-800">{health.consecutiveFailures}</span>
          </div>
          <div className="col-span-2 pt-1 border-t border-slate-200">
            <span className="block text-[10px] text-slate-400 uppercase font-semibold">Last Successful Ping</span>
            <span className="font-mono text-[11px] text-slate-700">{new Date(health.lastSuccessfulPing).toLocaleTimeString()}</span>
          </div>
        </div>

        {diagnosticMessage && (
          <div className="px-2.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px]">
            {diagnosticMessage}
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={() => {
              const res = MaruthamAutoRepairService.runManualDiagnostic();
              setDiagnosticMessage(res.message);
            }}
            className="flex-1 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-medium transition-colors shadow-sm"
          >
            Run Diagnostic
          </button>
          <button
            onClick={() => MaruthamAutoRepairService.toggleAutoRepair(!health.autoRepairEnabled)}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors"
          >
            {health.autoRepairEnabled ? 'Pause' : 'Resume'}
          </button>
        </div>
      </div>
    </div>
  );
};
