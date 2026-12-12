import { ErrorCategory } from '../types/autoRepair';

export interface ClassifiedError {
  category: ErrorCategory;
  message: string;
  isRetryable: boolean;
  suggestedAction: string;
}

export class ChatbotErrorHandler {
  static classify(error: unknown, component: string = 'Chatbot'): ClassifiedError {
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();

    const isIntentionalAbort =
      (error instanceof Error && error.name === 'AbortError') ||
      lower.includes('stopped by user') ||
      lower.includes('aborted by user');

    let category: ErrorCategory = 'JS_EXCEPTION';
    let isRetryable = true;
    let suggestedAction = 'Retrying operation with backoff';

    if (isIntentionalAbort) {
      category = 'API_TIMEOUT';
      isRetryable = false;
      suggestedAction = 'Request stopped by user.';
    } else if (
      lower.includes('paused by the platform administrator') ||
      lower.includes('unsupported') ||
      lower.includes('exceeds') ||
      lower.includes('please enter a farming question')
    ) {
      category = 'API_CONNECTION';
      isRetryable = false;
      suggestedAction = 'Request blocked by validation or administrator pause.';
    } else if (lower.includes('timeout') || lower.includes('etimedout')) {
      category = 'API_TIMEOUT';
      suggestedAction = 'Request timed out. Retrying with extended timeout.';
    } else if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('offline') || lower.includes('net::err')) {
      category = 'NETWORK_DISCONNECT';
      suggestedAction = 'Network connection lost. Reconnecting and queuing action.';
    } else if (lower.includes('rate limit') || lower.includes('429') || lower.includes('too many requests')) {
      category = 'RATE_LIMIT';
      isRetryable = false;
      suggestedAction = 'Rate limit reached. Please wait briefly before sending again.';
    } else if (lower.includes('json') || lower.includes('syntaxerror') || lower.includes('unexpected token')) {
      category = 'MALFORMED_JSON';
      suggestedAction = 'Malformed AI response received. Requesting formatted retry.';
    } else if (lower.includes('empty') || lower.includes('no response text')) {
      category = 'EMPTY_RESPONSE';
      suggestedAction = 'Empty response received. Regenerating AI output.';
    } else if (lower.includes('supabase') || lower.includes('auth') || lower.includes('jwt') || lower.includes('token expired')) {
      category = lower.includes('auth') ? 'SUPABASE_AUTH' : 'DATABASE_CONNECTION';
      suggestedAction = 'Authentication or database session error. Refreshing session token.';
      isRetryable = true;
    } else if (lower.includes('database') || lower.includes('postgres') || lower.includes('sql') || lower.includes('firestore')) {
      category = 'DATABASE_CONNECTION';
      suggestedAction = 'Database connection issue. Retrying transaction safely.';
    } else if (lower.includes('speech') || lower.includes('audio') || lower.includes('voice')) {
      category = 'VOICE_ASSISTANT_FAILURE';
      suggestedAction = 'Voice synthesis engine encountered error. Falling back to text mode.';
    } else if (lower.includes('history') || lower.includes('load messages')) {
      category = 'MESSAGE_HISTORY_FAILURE';
      suggestedAction = 'Failed to load chat history. Restoring from local cache.';
    } else if (lower.includes('send') || lower.includes('post message')) {
      category = 'MESSAGE_SEND_FAILURE';
      suggestedAction = 'Message delivery failed. Queuing in local outbox.';
    } else if (component.toLowerCase().includes('component') || lower.includes('render')) {
      category = 'COMPONENT_CRASH';
      isRetryable = false;
      suggestedAction = 'UI component error caught. Restoring safe component state.';
    } else {
      category = 'API_CONNECTION';
      suggestedAction = 'AI service endpoint unreachable. Attempting auto-reconnect.';
    }

    return {
      category,
      message,
      isRetryable,
      suggestedAction,
    };
  }
}
