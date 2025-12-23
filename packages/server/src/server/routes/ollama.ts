import { FastifyInstance, FastifyReply } from "fastify"
import { OllamaCloudClient, type OllamaCloudConfig, type ChatRequest } from "../../integrations/ollama-cloud"
import { Logger } from "../../logger"

interface OllamaRouteDeps {
  logger: Logger
}

export async function registerOllamaRoutes(
  app: FastifyInstance,
  deps: OllamaRouteDeps
) {
  const logger = deps.logger.child({ component: "ollama-routes" })

  // Get Ollama Cloud configuration
  app.get('/api/ollama/config', async (request, reply) => {
    try {
      const config = getOllamaConfig()
      return { config: { ...config, apiKey: config.apiKey ? '***' : undefined } }
    } catch (error) {
      logger.error({ error }, "Failed to get Ollama config")
      return reply.status(500).send({ error: "Failed to get Ollama configuration" })
    }
  })

  // Update Ollama Cloud configuration
  app.post('/api/ollama/config', {
    schema: {
      type: 'object',
      required: ['enabled'],
      properties: {
        enabled: { type: 'boolean' },
        apiKey: { type: 'string' },
        endpoint: { type: 'string' }
      }
    }
  }, async (request, reply) => {
    try {
      const { enabled, apiKey, endpoint } = request.body as any
      updateOllamaConfig({ enabled, apiKey, endpoint })
      logger.info("Ollama Cloud configuration updated")
      return { success: true, config: { enabled, endpoint, apiKey: apiKey ? '***' : undefined } }
    } catch (error) {
      logger.error({ error }, "Failed to update Ollama config")
      return reply.status(500).send({ error: "Failed to update Ollama configuration" })
    }
  })

  // Test Ollama Cloud connection
  app.post('/api/ollama/test', async (request, reply) => {
    try {
      const config = getOllamaConfig()
      if (!config.enabled) {
        return reply.status(400).send({ error: "Ollama Cloud is not enabled" })
      }

      const client = new OllamaCloudClient(config)
      const isConnected = await client.testConnection()
      
      return { connected: isConnected }
    } catch (error) {
      logger.error({ error }, "Ollama Cloud connection test failed")
      return reply.status(500).send({ error: "Connection test failed" })
    }
  })

  // List available models
  app.get('/api/ollama/models', async (request, reply) => {
    try {
      const config = getOllamaConfig()
      if (!config.enabled) {
        return reply.status(400).send({ error: "Ollama Cloud is not enabled" })
      }

      const client = new OllamaCloudClient(config)
      const models = await client.listModels()
      
      return { models }
    } catch (error) {
      logger.error({ error }, "Failed to list Ollama models")
      return reply.status(500).send({ error: "Failed to list models" })
    }
  })

  // Get cloud models only
  app.get('/api/ollama/models/cloud', async (request, reply) => {
    try {
      const config = getOllamaConfig()
      if (!config.enabled) {
        return reply.status(400).send({ error: "Ollama Cloud is not enabled" })
      }

      const client = new OllamaCloudClient(config)
      const cloudModels = await client.getCloudModels()
      
      return { models: cloudModels }
    } catch (error) {
      logger.error({ error }, "Failed to list cloud models")
      return reply.status(500).send({ error: "Failed to list cloud models" })
    }
  })

  // Chat completion endpoint
  app.post('/api/ollama/chat', {
    schema: {
      type: 'object',
      required: ['model', 'messages'],
      properties: {
        model: { type: 'string' },
        messages: { 
          type: 'array',
          items: {
            type: 'object',
            required: ['role', 'content'],
            properties: {
              role: { type: 'string', enum: ['user', 'assistant', 'system'] },
              content: { type: 'string' }
            }
          }
        },
        stream: { type: 'boolean' },
        options: {
          type: 'object',
          properties: {
            temperature: { type: 'number', minimum: 0, maximum: 2 },
            top_p: { type: 'number', minimum: 0, maximum: 1 }
          }
        }
      }
    }
  }, async (request, reply) => {
    try {
      const config = getOllamaConfig()
      if (!config.enabled) {
        return reply.status(400).send({ error: "Ollama Cloud is not enabled" })
      }

      const client = new OllamaCloudClient(config)
      const chatRequest = request.body as ChatRequest
      
      // Set appropriate headers for streaming
      if (chatRequest.stream) {
        reply.raw.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        })

        try {
          const stream = await client.chat(chatRequest)
          
          for await (const chunk of stream) {
            reply.raw.write(`data: ${JSON.stringify(chunk)}\n\n`)
            
            if (chunk.done) {
              reply.raw.write('data: [DONE]\n\n')
              break
            }
          }
          
          reply.raw.end()
        } catch (streamError) {
          logger.error({ error: streamError }, "Streaming failed")
          reply.raw.end()
        }
      } else {
        const response = await client.chat(chatRequest)
        return response
      }
    } catch (error) {
      logger.error({ error }, "Ollama chat request failed")
      return reply.status(500).send({ error: "Chat request failed" })
    }
  })

  // Pull model endpoint
  app.post('/api/ollama/pull', {
    schema: {
      type: 'object',
      required: ['model'],
      properties: {
        model: { type: 'string' }
      }
    }
  }, async (request, reply) => {
    try {
      const config = getOllamaConfig()
      if (!config.enabled) {
        return reply.status(400).send({ error: "Ollama Cloud is not enabled" })
      }

      const client = new OllamaCloudClient(config)
      const { model } = request.body as any
      
      // Start async pull operation
      client.pullModel(model).catch(error => {
        logger.error({ error, model }, "Failed to pull model")
      })
      
      return { message: `Started pulling model: ${model}` }
    } catch (error) {
      logger.error({ error }, "Failed to initiate model pull")
      return reply.status(500).send({ error: "Failed to start model pull" })
    }
  })

  logger.info("Ollama Cloud routes registered")
}

// Configuration management functions
function getOllamaConfig(): OllamaCloudConfig {
  try {
    const stored = localStorage.getItem('ollama_cloud_config')
    return stored ? JSON.parse(stored) : { enabled: false, endpoint: "https://ollama.com" }
  } catch {
    return { enabled: false, endpoint: "https://ollama.com" }
  }
}

function updateOllamaConfig(config: Partial<OllamaCloudConfig>): void {
  const current = getOllamaConfig()
  const updated = { ...current, ...config }
  localStorage.setItem('ollama_cloud_config', JSON.stringify(updated))
}