import { describe, it, expect, vi } from 'vitest'
import { OpenRouterFreeTransportAdapter } from '../src/transport.js'
import { OpenRouterFreeModelManager } from '../src/models-fetcher.js'

describe('OpenRouterFreeTransportAdapter', () => {
  it('streams response from OpenRouter API correctly', async () => {
    const mockModelManager = {
      getFreeModels: vi.fn().mockResolvedValue([
        { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B' },
      ]),
    } as unknown as OpenRouterFreeModelManager

    const transport = new OpenRouterFreeTransportAdapter(mockModelManager)

    const sseChunks = [
      'data: {"id":"gen-123","choices":[{"delta":{"content":"Hello"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
      'data: [DONE]\n\n',
    ]

    const mockResponseStream = new ReadableStream({
      start(controller) {
        for (const chunk of sseChunks) {
          controller.enqueue(new TextEncoder().encode(chunk))
        }
        controller.close()
      },
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      body: mockResponseStream,
    }))

    const events: any[] = []
    for await (const event of transport.stream({
      messages: [{ role: 'user', content: 'Hi' }],
    }, {
      providerId: 'openrouter-free',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
    })) {
      events.push(event)
    }

    expect(events).toContainEqual({ type: 'text_delta', content: 'Hello' })
    expect(events).toContainEqual({ type: 'text_delta', content: ' world' })
    const doneEvent = events.find(e => e.type === 'done')
    expect(doneEvent).toBeDefined()
    expect(doneEvent.response.content).toBe('Hello world')
  })

  it('sends an empty string, never null, for empty tool message content', async () => {
    const mockModelManager = {
      getFreeModels: vi.fn().mockResolvedValue([
        { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B' },
      ]),
    } as unknown as OpenRouterFreeModelManager

    const transport = new OpenRouterFreeTransportAdapter(mockModelManager)

    const mockResponseStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ok"}}]}\n\n'))
        controller.close()
      },
    })

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, body: mockResponseStream })
    vi.stubGlobal('fetch', fetchMock)

    for await (const _event of transport.stream(
      {
        messages: [
          { role: 'user', content: 'Run it' },
          {
            role: 'assistant',
            content: '',
            toolCalls: [{ id: 'call-1', name: 'run_command', arguments: { command: 'ls' } }],
          },
          { role: 'tool', content: '', toolCallId: 'call-1' },
        ],
      } as any,
      {
        providerId: 'openrouter-free',
        model: 'meta-llama/llama-3.3-70b-instruct:free',
      } as any,
    )) {
      // consume stream
    }

    const [, requestInit] = fetchMock.mock.calls[0]
    const body = JSON.parse(requestInit.body)
    const toolMessage = body.messages.find((m: any) => m.role === 'tool')
    expect(toolMessage).toBeDefined()
    expect(toolMessage.content).toBe('')
    expect(toolMessage.content).not.toBeNull()
  })
})
