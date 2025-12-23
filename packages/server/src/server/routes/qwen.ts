import { FastifyInstance, FastifyReply } from "fastify"
import { Logger } from "../../logger"

interface QwenRouteDeps {
  logger: Logger
}

export async function registerQwenRoutes(
  app: FastifyInstance,
  deps: QwenRouteDeps
) {
  const logger = deps.logger.child({ component: "qwen-routes" })

  // Get OAuth URL for Qwen authentication
  app.get('/api/qwen/oauth/url', async (request, reply) => {
    try {
      const { clientId, redirectUri } = request.query as any
      
      if (!clientId) {
        return reply.status(400).send({ error: "Client ID is required" })
      }

      const authUrl = new URL('https://qwen.ai/oauth/authorize')
      authUrl.searchParams.set('response_type', 'code')
      authUrl.searchParams.set('client_id', clientId)
      authUrl.searchParams.set('redirect_uri', redirectUri || `${request.protocol}//${request.host}/auth/qwen/callback`)
      authUrl.searchParams.set('scope', 'read write')
      authUrl.searchParams.set('state', generateState())

      return { authUrl: authUrl.toString() }
    } catch (error) {
      logger.error({ error }, "Failed to generate OAuth URL")
      return reply.status(500).send({ error: "Failed to generate OAuth URL" })
    }
  })

  // Exchange authorization code for token
  app.post('/api/qwen/oauth/exchange', {
    schema: {
      type: 'object',
      required: ['code', 'state'],
      properties: {
        code: { type: 'string' },
        state: { type: 'string' },
        client_id: { type: 'string' },
        redirect_uri: { type: 'string' }
      }
    }
  }, async (request, reply) => {
    try {
      const { code, state, client_id, redirect_uri } = request.body as any
      
      // Exchange code for token with Qwen
      const tokenResponse = await fetch('https://qwen.ai/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: client_id,
          code,
          redirect_uri: redirect_uri
        })
      })

      if (!tokenResponse.ok) {
        throw new Error(`Token exchange failed: ${tokenResponse.statusText}`)
      }

      const tokenData = await tokenResponse.json()
      
      // Get user info
      const userResponse = await fetch('https://qwen.ai/api/user', {
        headers: {
          'Authorization': `Bearer ${tokenData.access_token}`
        }
      })

      if (!userResponse.ok) {
        throw new Error(`Failed to fetch user info: ${userResponse.statusText}`)
      }

      const userData = await userResponse.json()

      return {
        success: true,
        user: userData,
        token: {
          access_token: tokenData.access_token,
          token_type: tokenData.token_type,
          expires_in: tokenData.expires_in,
          scope: tokenData.scope
        }
      }
    } catch (error) {
      logger.error({ error }, "Qwen OAuth token exchange failed")
      return reply.status(500).send({ error: "OAuth exchange failed" })
    }
  })

  // Get user info
  app.get('/api/qwen/user', async (request, reply) => {
    try {
      const authHeader = request.headers.authorization
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return reply.status(401).send({ error: "Authorization required" })
      }

      const token = authHeader.substring(7)
      const userResponse = await fetch('https://qwen.ai/api/user', {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      })

      if (!userResponse.ok) {
        return reply.status(401).send({ error: "Invalid token" })
      }

      const userData = await userResponse.json()
      return { user: userData }
    } catch (error) {
      logger.error({ error }, "Failed to fetch Qwen user info")
      return reply.status(500).send({ error: "Failed to fetch user info" })
    }
  })

  logger.info("Qwen OAuth routes registered")
}

function generateState(): string {
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36)
}