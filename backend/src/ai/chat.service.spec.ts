import { BadRequestException } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { AiService } from './ai.service';
import { ChatService } from './chat.service';
import { CHAT_TOOLS, ChatTools } from './chat.tools';

describe('ChatService', () => {
  const user: AuthUser = { id: 'u1', email: 'u@example.test', role: 'MANAGER' };

  function createService() {
    const chat = jest.fn().mockResolvedValue('answer');
    const run = jest.fn().mockResolvedValue({ content: '[]' });
    const service = new ChatService(
      { chat } as unknown as AiService,
      { run } as unknown as ChatTools,
    );
    return { service, chat, run };
  }

  it('drops leading assistant turns and passes the tools through', async () => {
    const { service, chat } = createService();
    await expect(
      service.reply(
        [
          { role: 'assistant', content: 'Hi! How can I help?' },
          { role: 'user', content: 'Any follow-ups today?' },
        ],
        user,
      ),
    ).resolves.toBe('answer');
    const [messages, options] = chat.mock.calls[0];
    expect(messages).toEqual([{ role: 'user', content: 'Any follow-ups today?' }]);
    expect(options.tools).toBe(CHAT_TOOLS);
    expect(options.system[1].text).toContain('Current user role: MANAGER');
  });

  it('runs tools as the requesting user', async () => {
    const { service, chat, run } = createService();
    await service.reply([{ role: 'user', content: 'x' }], user);
    await chat.mock.calls[0][1].runTool('get_followups', { days_ahead: 1 });
    expect(run).toHaveBeenCalledWith('get_followups', { days_ahead: 1 }, user);
  });

  it('rejects a history that does not end with the user', async () => {
    const { service } = createService();
    await expect(
      service.reply(
        [
          { role: 'user', content: 'x' },
          { role: 'assistant', content: 'y' },
        ],
        user,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
