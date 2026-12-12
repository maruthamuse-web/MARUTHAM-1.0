export type ErrorCategory = 
  | 'API_CONNECTION'
  | 'API_TIMEOUT'
  | 'INVALID_API_RESPONSE'
  | 'EMPTY_RESPONSE'
  | 'MALFORMED_JSON'
  | 'DATABASE_CONNECTION'
  | 'SUPABASE_AUTH'
  | 'RATE_LIMIT'
  | 'NETWORK_DISCONNECT'
  | 'MESSAGE_SEND_FAILURE'
  | 'MESSAGE_HISTORY_FAILURE'
  | 'VOICE_ASSISTANT_FAILURE'
  | 'JS_EXCEPTION'
  | 'COMPONENT_CRASH';

export type SystemHealthStatus = 'healthy' | 'degraded' | 'recovering' | 'failed' | 'offline';

export interface RepairIncident {
  id: string;
  timestamp: string;
  category: ErrorCategory;
  component: string;
  errorMessage: string;
  stackTrace?: string;
  recoveryAttempted: boolean;
  recoverySuccess: boolean;
  actionTaken: string;
  retryCount: number;
}

export interface ChatbotHealthState {
  status: SystemHealthStatus;
  lastCheckTime: string;
  activeIncidentsCount: number;
  consecutiveFailures: number;
  lastSuccessfulPing: string;
  autoRepairEnabled: boolean;
  fallbackAiActive: boolean;
}

export interface AutoRepairConfig {
  autoRepairEnabled: boolean;
  maxRetries: number;
  backoffFactorMs: number;
  fallbackProviderEnabled: boolean;
  healthCheckIntervalMs: number;
}
