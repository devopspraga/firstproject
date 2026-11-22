import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';

export type AiEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AiCompleteOptions {
  system?: string;
  effort?: AiEffort;
  maxTokens?: number;
}

export interface AiToolOutcome {
  content: string;
  isError?: boolean;
}

export interface AiChatOptions {
  system: string | Anthropic.Beta.BetaTextBlockParam[];
  tools: Anthropic.Beta.BetaTool[];
  runTool: (name: string, input: unknown) => Promise<AiToolOutcome>;
  effort?: AiEffort;
  maxTokens?: number;
  maxTurns?: number;
}

const DEFAULT_MODEL = 'claude-opus-5-5';

function textOf(response: Anthropic.Beta.BetaMessage): string {
  return response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private client?: Anthropic;

  constructor(private readonly config: ConfigService) {}

  /** Lazily created so the API still boots when no Anthropic credentials are configured. */
  private getClient(): Anthropic {
    if (!this.client) {
      try {
        // Resolves ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN / `ant auth login` profile.
        this.client = new Anthropic();
      } catch {
        throw new ServiceUnavailableException('AI assistant is not configured.');
      }
    }
    return this.client;
  }

  async complete(prompt: string, options: AiCompleteOptions = {}): Promise<string> {
    const response = await this.send({
      max_tokens: options.maxTokens ?? 16000,
      ...(options.system ? { system: options.system } : {}),
      effort: options.effort,
      messages: [{ role: 'user', content: prompt }],
    });
    if (response.stop_reason === 'max_tokens') {
      this.logger.warn('Response truncated at max_tokens');
    }
    return textOf(response);
  }

  /**
   * Runs a client-side tool loop until the model answers without calling a tool.
   * Tool results for one turn are sent back together in a single user message.
   */
  async chat(
    messages: Anthropic.Beta.BetaMessageParam[],
    options: AiChatOptions,
  ): Promise<string> {
    const conversation = [...messages];
    const maxTurns = options.maxTurns ?? 6;

    for (let turn = 0; turn < maxTurns; turn++) {
      const response = await this.send({
        max_tokens: options.maxTokens ?? 16000,
        system: options.system,
        effort: options.effort,
        tools: options.tools,
        // Caches the growing conversation between iterations of this loop.
        cache_control: { type: 'ephemeral' },
        messages: conversation,
      });

      if (response.stop_reason === 'max_tokens') {
        // A truncated turn may hold a half-written tool call, which must not run.
        this.logger.warn('Chat turn truncated at max_tokens');
        const text = textOf(response);
        if (text) return text;
        throw new UnprocessableEntityException(
          'The answer was too long. Try a narrower question.',
        );
      }

      if (response.stop_reason === 'pause_turn') {
        conversation.push({ role: 'assistant', content: response.content });
        continue;
      }

      const toolUses = response.content.filter(
        (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use',
      );
      if (response.stop_reason !== 'tool_use' || toolUses.length === 0) {
        return textOf(response);
      }

      // Append the assistant turn unchanged so its thinking blocks stay valid.
      conversation.push({ role: 'assistant', content: response.content });
      const results = await Promise.all(
        toolUses.map(
          async (block): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
            const outcome = await options.runTool(block.name, block.input);
            return {
              type: 'tool_result',
              tool_use_id: block.id,
              content: outcome.content,
              ...(outcome.isError ? { is_error: true } : {}),
            };
          },
        ),
      );
      conversation.push({ role: 'user', content: results });
    }

    this.logger.warn(`Chat stopped after ${maxTurns} tool turns`);
    throw new UnprocessableEntityException(
      'The assistant needed too many steps. Try a narrower question.',
    );
  }

  /** One Messages API request with fallbacks, error mapping and refusal handling. */
  private async send(
    params: Omit<
      Anthropic.Beta.MessageCreateParamsNonStreaming,
      'model' | 'output_config'
    > & {
      effort?: AiEffort;
    },
  ): Promise<Anthropic.Beta.BetaMessage> {
    const { effort: requestedEffort, ...rest } = params;
    const model = this.config.get<string>('ANTHROPIC_MODEL') ?? DEFAULT_MODEL;
    const effort =
      requestedEffort ??
      (this.config.get<string>('ANTHROPIC_EFFORT') as AiEffort | undefined) ??
      'medium';

    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.getClient().beta.messages.create({
        ...rest,
        model,
        output_config: { effort },
        // On a safety-classifier refusal, re-run on a server-chosen fallback model in the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      });
    } catch (error) {
      throw this.mapError(error);
    }

    if (response.stop_reason === 'refusal') {
      this.logger.warn(
        `Request refused (category: ${response.stop_details?.category ?? 'unknown'})`,
      );
      throw new UnprocessableEntityException('The AI assistant declined this request.');
    }
    return response;
  }

  private mapError(error: unknown): HttpException {
    if (
      error instanceof Anthropic.AuthenticationError ||
      error instanceof Anthropic.PermissionDeniedError
    ) {
      this.logger.error(`Anthropic credentials rejected: ${error.message}`);
      return new ServiceUnavailableException('AI assistant is not configured.');
    }
    if (error instanceof Anthropic.RateLimitError) {
      return new HttpException(
        'AI assistant is busy, try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (error instanceof Anthropic.BadRequestError) {
      this.logger.error(`Anthropic rejected request: ${error.message}`);
      return new BadGatewayException('AI request was rejected.');
    }
    if (error instanceof Anthropic.APIError) {
      this.logger.error(
        `Anthropic API error ${error.status ?? 'network'}: ${error.message}`,
      );
      return new BadGatewayException('AI assistant is unavailable.');
    }
    if (error instanceof HttpException) return error;
    this.logger.error('Unexpected AI error', error as Error);
    return new BadGatewayException('AI assistant is unavailable.');
  }
}
