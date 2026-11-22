import {
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import { AiService } from './ai.service';

describe('AiService', () => {
  const config = {
    get: jest.fn().mockReturnValue(undefined),
  } as unknown as ConfigService;
  let service: AiService;
  let create: jest.Mock;

  beforeEach(() => {
    service = new AiService(config);
    create = jest.fn();
    (service as unknown as { client: unknown }).client = {
      beta: { messages: { create } },
    };
  });

  it('sends the prompt to the default model and joins text blocks', async () => {
    create.mockResolvedValue({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'world' },
      ],
    });

    await expect(service.complete('Hi', { system: 'Be brief' })).resolves.toBe(
      'Hello world',
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'claude-opus-5-5',
        system: 'Be brief',
        output_config: { effort: 'medium' },
        fallbacks: 'default',
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    );
  });

  it('maps a refusal to 422', async () => {
    create.mockResolvedValue({
      stop_reason: 'refusal',
      stop_details: { category: null },
      content: [],
    });
    await expect(service.complete('x')).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('maps rejected credentials to 503', async () => {
    create.mockRejectedValue(
      new Anthropic.AuthenticationError(
        401,
        { type: 'error' },
        'invalid x-api-key',
        new Headers(),
      ),
    );
    await expect(service.complete('x')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  describe('chat', () => {
    const tools = [
      {
        name: 'get_followups',
        input_schema: { type: 'object' as const, properties: {} },
      },
    ];

    it('runs tool calls and sends all results back in one user message', async () => {
      const toolTurn = {
        stop_reason: 'tool_use',
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          {
            type: 'tool_use',
            id: 't1',
            name: 'get_followups',
            input: { days_ahead: 1 },
          },
          {
            type: 'tool_use',
            id: 't2',
            name: 'search_customers',
            input: { query: 'x' },
          },
        ],
      };
      create.mockResolvedValueOnce(toolTurn).mockResolvedValueOnce({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: 'Two tasks are due.' }],
      });
      const runTool = jest
        .fn()
        .mockResolvedValueOnce({ content: '[]' })
        .mockResolvedValueOnce({ content: 'bad input', isError: true });

      await expect(
        service.chat([{ role: 'user', content: 'Due today?' }], {
          system: 'sys',
          tools,
          runTool,
        }),
      ).resolves.toBe('Two tasks are due.');

      expect(runTool).toHaveBeenCalledTimes(2);
      const secondRequest = create.mock.calls[1][0];
      expect(secondRequest.messages).toEqual([
        { role: 'user', content: 'Due today?' },
        { role: 'assistant', content: toolTurn.content },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 't1', content: '[]' },
            {
              type: 'tool_result',
              tool_use_id: 't2',
              content: 'bad input',
              is_error: true,
            },
          ],
        },
      ]);
      expect(secondRequest).toEqual(
        expect.objectContaining({
          model: 'claude-opus-5-5',
          fallbacks: 'default',
          max_tokens: 16000,
          tools,
        }),
      );
    });

    it('does not run a tool call cut off by max_tokens', async () => {
      create.mockResolvedValue({
        stop_reason: 'max_tokens',
        content: [{ type: 'tool_use', id: 't1', name: 'get_followups', input: {} }],
      });
      const runTool = jest.fn();
      await expect(
        service.chat([{ role: 'user', content: 'x' }], { system: 's', tools, runTool }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(runTool).not.toHaveBeenCalled();
    });

    it('maps a refusal mid-loop to 422', async () => {
      create.mockResolvedValue({
        stop_reason: 'refusal',
        stop_details: null,
        content: [],
      });
      await expect(
        service.chat([{ role: 'user', content: 'x' }], {
          system: 's',
          tools,
          runTool: jest.fn(),
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('stops after the turn limit', async () => {
      create.mockResolvedValue({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't', name: 'get_followups', input: {} }],
      });
      await expect(
        service.chat([{ role: 'user', content: 'x' }], {
          system: 's',
          tools,
          runTool: jest.fn().mockResolvedValue({ content: '[]' }),
          maxTurns: 2,
        }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(create).toHaveBeenCalledTimes(2);
    });
  });
});
