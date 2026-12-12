import { ChatbotErrorHandler, ClassifiedError } from './ChatbotErrorHandler';

export interface RetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  backoffFactor?: number;
  onRetry?: (attempt: number, error: ClassifiedError) => void;
}

export class ChatbotRetryManager {
  static async executeWithRetry<T>(
    operation: () => Promise<T>,
    component: string = 'Chatbot',
    options: RetryOptions = {}
  ): Promise<T> {
    const maxRetries = options.maxRetries ?? 3;
    const initialDelayMs = options.initialDelayMs ?? 1000;
    const backoffFactor = options.backoffFactor ?? 2;

    let attempt = 0;
    let lastError: unknown;

    while (attempt <= maxRetries) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        attempt++;
        const classified = ChatbotErrorHandler.classify(error, component);

        if (options.onRetry) {
          options.onRetry(attempt, classified);
        }

        if (attempt > maxRetries || !classified.isRetryable) {
          throw error;
        }

        const delay = initialDelayMs * Math.pow(backoffFactor, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    throw lastError;
  }
}
