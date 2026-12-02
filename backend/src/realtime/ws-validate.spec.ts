import { WsSendMessageDto, WsTypingDto } from './dto/ws.dto';
import { WsError, parsePayload } from './ws-validate';

const id = '3f2b8c1e-5d4a-4b6f-9a1c-0e7d8f9a2b3c';

describe('parsePayload', () => {
  it('returns a sanitised, typed object', () => {
    const dto = parsePayload(WsSendMessageDto, { conversationId: id, body: '  <b>Hi</b>  there ' });
    expect(dto).toMatchObject({ conversationId: id, body: 'Hi  there' });
  });

  it.each([undefined, null, 'text', 42, [], {}, { conversationId: id }, { conversationId: 'x', body: 'hi' }, { conversationId: id, body: 'hi', admin: true }, { conversationId: id, body: '<i></i>' }])(
    'rejects %p', (input) => expect(() => parsePayload(WsSendMessageDto, input)).toThrow(WsError),
  );

  it('reports which fields failed', () => {
    try {
      parsePayload(WsTypingDto, { conversationId: 'bad', isTyping: 'yes' });
      fail('should throw');
    } catch (e) {
      expect((e as WsError).code).toBe('VALIDATION_ERROR');
      expect((e as WsError).details.map((d) => (d as { field: string }).field).sort()).toEqual(['conversationId', 'isTyping']);
    }
  });
});
