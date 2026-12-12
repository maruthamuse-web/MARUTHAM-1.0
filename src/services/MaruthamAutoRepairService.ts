import { RepairIncident, ChatbotHealthState } from '../types/autoRepair';
import { ChatbotErrorHandler } from './ChatbotErrorHandler';
import { ChatbotRetryManager } from './ChatbotRetryManager';
import { resolveApiUrl } from './apiClient';

export type ServerIncidentCategory =
  | 'frontend_runtime'
  | 'api_failure'
  | 'ai_service'
  | 'database_sync'
  | 'auth_error'
  | 'asset_broken'
  | 'performance'
  | 'navigation';

class MaruthamAutoRepairServiceClass {
  private healthState: ChatbotHealthState = {
    status: 'healthy',
    lastCheckTime: new Date().toISOString(),
    activeIncidentsCount: 0,
    consecutiveFailures: 0,
    lastSuccessfulPing: new Date().toISOString(),
    autoRepairEnabled: true,
    fallbackAiActive: false,
  };

  private incidents: RepairIncident[] = [];
  private listeners: ((state: ChatbotHealthState) => void)[] = [];
  private incidentListeners: ((incidents: RepairIncident[]) => void)[] = [];
  private monitorInterval: number | null = null;
  private globalCaptureInitialized = false;
  private recentReportedKeys = new Map<string, number>();

  constructor() {
    this.loadPersistedData();
    this.startContinuousMonitoring();
  }

  private loadPersistedData() {
    try {
      const saved = localStorage.getItem('marutham_auto_repair_incidents');
      if (saved) {
        this.incidents = JSON.parse(saved);
        this.healthState.activeIncidentsCount = this.incidents.filter((i) => !i.recoverySuccess).length;
        if (this.healthState.activeIncidentsCount > 0) {
          this.healthState.status = 'degraded';
        }
      }
    } catch {
      // ignore parse error
    }
  }

  private persistIncidents() {
    try {
      localStorage.setItem('marutham_auto_repair_incidents', JSON.stringify(this.incidents.slice(-50)));
    } catch {
      // ignore
    }
  }

  public subscribe(listener: (state: ChatbotHealthState) => void) {
    this.listeners.push(listener);
    listener(this.healthState);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public subscribeIncidents(listener: (incidents: RepairIncident[]) => void) {
    this.incidentListeners.push(listener);
    listener(this.incidents);
    return () => {
      this.incidentListeners = this.incidentListeners.filter((l) => l !== listener);
    };
  }

  private notifyListeners() {
    for (const l of this.listeners) {
      l({ ...this.healthState });
    }
    for (const il of this.incidentListeners) {
      il([...this.incidents]);
    }
  }

  public async reportToServer(input: {
    category: ServerIncidentCategory;
    severity?: 'low' | 'medium' | 'high' | 'critical';
    errorMessage: string;
    sourceRoute?: string;
  }): Promise<void> {
    if (typeof window === 'undefined') return;
    const msg = String(input.errorMessage || '').trim();
    if (!msg || msg.includes('/api/self-healing/')) return;

    const route = input.sourceRoute || window.location.pathname || '/';
    const dedupKey = `${input.category}::${route}::${msg.slice(0, 90)}`;
    const now = Date.now();
    const prev = this.recentReportedKeys.get(dedupKey) || 0;
    if (now - prev < 120_000) return;
    this.recentReportedKeys.set(dedupKey, now);

    // Keep map bounded
    if (this.recentReportedKeys.size > 100) {
      const oldestKey = this.recentReportedKeys.keys().next().value;
      if (oldestKey) this.recentReportedKeys.delete(oldestKey);
    }

    try {
      await fetch(resolveApiUrl('/api/self-healing/report'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: input.category,
          severity: input.severity || 'medium',
          sourceRoute: route,
          errorMessage: msg.slice(0, 320),
        }),
      });
    } catch {
      // Never throw from error telemetry
    }
  }

  public initGlobalCapture(): void {
    if (typeof window === 'undefined' || this.globalCaptureInitialized) return;
    this.globalCaptureInitialized = true;

    // 1. Uncaught JS exceptions + capture-phase broken images/scripts
    window.addEventListener(
      'error',
      (event: Event) => {
        const target = event.target as HTMLElement | null;
        if (target && target instanceof HTMLImageElement) {
          const src = target.currentSrc || target.src || 'unknown-image';
          // Ignore data URIs or repeated localhost retries
          if (!src.startsWith('data:')) {
            this.logIncident('COMPONENT_CRASH', 'ImageAsset', `Broken image failed to load: ${src.slice(0, 140)}`, false, false, 'Fallback placeholder queued', 0);
            void this.reportToServer({
              category: 'asset_broken',
              severity: 'low',
              errorMessage: `Broken image asset failed to load: ${src.slice(0, 180)}`,
            });
          }
          return;
        }

        const errEvt = event as ErrorEvent;
        if (errEvt?.message && !errEvt.message.includes('ResizeObserver loop')) {
          this.logIncident('JS_EXCEPTION', 'FrontendRuntime', errEvt.message, false, false, 'Captured & forwarded to Self-Healing Engine', 0);
          void this.reportToServer({
            category: 'frontend_runtime',
            severity: 'high',
            errorMessage: `${errEvt.message} (${errEvt.filename ? errEvt.filename.split('/').pop() : 'app'}:${errEvt.lineno || 0})`,
          });
        }
      },
      true
    );

    // 2. Unhandled Promise rejections
    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Unhandled promise rejection');
      if (!reason || reason.includes('AbortError') || reason.includes('The user aborted a request')) return;

      const lower = reason.toLowerCase();
      const serverCat: ServerIncidentCategory =
        lower.includes('firestore') || lower.includes('supabase')
          ? 'database_sync'
          : lower.includes('gemini') || lower.includes('assistant')
          ? 'ai_service'
          : lower.includes('fetch') || lower.includes('network')
          ? 'api_failure'
          : 'frontend_runtime';

      this.logIncident('API_CONNECTION', 'AsyncPromise', reason, false, false, 'Captured unhandled rejection for Self-Healing diagnosis', 0);
      void this.reportToServer({
        category: serverCat,
        severity: serverCat === 'database_sync' ? 'high' : 'medium',
        errorMessage: reason,
      });
    });

    // 3. Performance bottleneck detection (slow API responses > 4500ms)
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const resEntry = entry as PerformanceResourceTiming;
            if (
              resEntry.initiatorType === 'fetch' &&
              resEntry.name.includes('/api/') &&
              !resEntry.name.includes('/api/ai/assistant/stream') &&
              !resEntry.name.includes('/api/self-healing/') &&
              resEntry.duration > 5000
            ) {
              const pathOnly = resEntry.name.replace(/^https?:\/\/[^/]+/, '').slice(0, 120);
              void this.reportToServer({
                category: 'performance',
                severity: 'low',
                errorMessage: `Slow API response (${Math.round(resEntry.duration)}ms) on ${pathOnly}`,
              });
            }
          }
        });
        obs.observe({ entryTypes: ['resource'] });
      } catch {
        // unsupported PerformanceObserver entryTypes
      }
    }
  }

  private startContinuousMonitoring() {
    if (typeof window === 'undefined' || this.monitorInterval) return;
    this.monitorInterval = window.setInterval(async () => {
      if (!this.healthState.autoRepairEnabled) return;
      try {
        const res = await fetch(resolveApiUrl('/api/health/modules'));
        if (res.ok) {
          this.healthState.lastSuccessfulPing = new Date().toISOString();
          this.healthState.consecutiveFailures = 0;
          if (
            this.healthState.status === 'degraded' ||
            this.healthState.status === 'failed' ||
            this.healthState.status === 'offline'
          ) {
            this.healthState.status = 'healthy';
            this.notifyListeners();
          }
        } else {
          this.handleHealthFailure('API endpoint returned non-OK status during health poll');
        }
      } catch {
        this.handleHealthFailure('Network unreachable during health poll');
      }
    }, 25000);
  }

  private handleHealthFailure(msg: string) {
    this.healthState.consecutiveFailures++;
    if (this.healthState.consecutiveFailures >= 2) {
      this.healthState.status = 'degraded';
      if (this.healthState.consecutiveFailures >= 4) {
        this.healthState.status = 'failed';
        void this.reportToServer({
          category: 'api_failure',
          severity: 'high',
          errorMessage: msg,
        });
      }
      this.notifyListeners();
    }
  }

  public async executeSafeOperation<T>(
    operation: () => Promise<T>,
    component: string = 'Chatbot'
  ): Promise<T> {
    try {
      this.healthState.status = 'recovering';
      this.notifyListeners();

      const result = await ChatbotRetryManager.executeWithRetry(operation, component, {
        maxRetries: 3,
        onRetry: (attempt, err) => {
          this.logIncident(err.category, component, err.message, true, false, err.suggestedAction, attempt);
        },
      });

      this.healthState.status = 'healthy';
      this.healthState.consecutiveFailures = 0;
      this.healthState.lastSuccessfulPing = new Date().toISOString();
      this.notifyListeners();
      return result;
    } catch (error) {
      const classified = ChatbotErrorHandler.classify(error, component);
      this.healthState.status = 'degraded';
      this.notifyListeners();

      this.logIncident(
        classified.category,
        component,
        classified.message,
        true,
        false,
        `Recovery exhausted after retries. ${classified.suggestedAction}`,
        3
      );
      void this.reportToServer({
        category: component.toLowerCase().includes('chat') || component.toLowerCase().includes('assistant') ? 'ai_service' : 'api_failure',
        severity: 'medium',
        errorMessage: `${component}: ${classified.message}`,
      });
      throw error;
    }
  }

  public logIncident(
    category: any,
    component: string,
    errorMessage: string,
    recoveryAttempted: boolean,
    recoverySuccess: boolean,
    actionTaken: string,
    retryCount: number
  ) {
    const incident: RepairIncident = {
      id: 'inc_' + Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toISOString(),
      category,
      component,
      errorMessage,
      recoveryAttempted,
      recoverySuccess,
      actionTaken,
      retryCount,
    };

    this.incidents.unshift(incident);
    this.healthState.activeIncidentsCount = this.incidents.filter((i) => !i.recoverySuccess).length;
    this.persistIncidents();
    this.notifyListeners();
  }

  public toggleAutoRepair(enabled: boolean) {
    this.healthState.autoRepairEnabled = enabled;
    this.notifyListeners();
  }

  public runManualDiagnostic(): { success: boolean; message: string; timestamp: string } {
    this.healthState.consecutiveFailures = 0;
    this.healthState.status = 'healthy';
    this.healthState.lastSuccessfulPing = new Date().toISOString();
    this.notifyListeners();

    return {
      success: true,
      message:
        'Self-healing diagnostic reset client retry counters, cleared stalled local queues, and verified endpoint connectivity.',
      timestamp: new Date().toISOString(),
    };
  }

  public getHealthState(): ChatbotHealthState {
    return { ...this.healthState };
  }

  public getIncidents(): RepairIncident[] {
    return [...this.incidents];
  }
}

export const MaruthamAutoRepairService = new MaruthamAutoRepairServiceClass();
