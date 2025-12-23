/**
 * Qwen Code OAuth Integration
 * Provides OAuth authentication and API access for Qwen Code
 */

import { nanoid } from 'nanoid'
import type { AxiosInstance, AxiosResponse } from 'axios'
import { createSignal, onMount } from 'solid-js'

// Configuration schema
export interface QwenConfig {
  clientId?: string
  redirectUri?: string
  scope?: string
  baseUrl?: string
}

export interface QwenAuthToken {
  access_token: string
  token_type: string
  expires_in: number
  refresh_token?: string
  scope?: string
  created_at: number
}

export interface QwenUser {
  id: string
  username: string
  email?: string
  avatar?: string
  tier: string
  limits: {
    requests_per_day: number
    requests_per_minute: number
  }
}

export interface QwenOAuthState {
  state: string
  code_verifier: string
  code_challenge: string
  redirect_uri: string
}

export class QwenOAuthManager {
  private config: Required<QwenConfig>
  private tokenStorageKey = 'qwen_oauth_token'
  private userStorageKey = 'qwen_user_info'

  constructor(config: QwenConfig = {}) {
    this.config = {
      clientId: config.clientId || 'qwen-code-client',
      redirectUri: config.redirectUri || `${window.location.origin}/auth/qwen/callback`,
      scope: config.scope || 'read write',
      baseUrl: config.baseUrl || 'https://qwen.ai'
    }
  }

  /**
   * Generate OAuth URL for authentication
   */
  async generateAuthUrl(): Promise<{ url: string; state: QwenOAuthState }> {
    const state = await this.generateOAuthState()
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      scope: this.config.scope,
      state: state.state,
      code_challenge: state.code_challenge,
      code_challenge_method: 'S256'
    })

    const authUrl = `${this.config.baseUrl}/oauth/authorize?${params.toString()}`
    
    return {
      url: authUrl,
      state
    }
  }

  /**
   * Exchange authorization code for access token
   */
  async exchangeCodeForToken(code: string, state: string): Promise<QwenAuthToken> {
    const storedState = this.getOAuthState(state)
    if (!storedState) {
      throw new Error('Invalid OAuth state')
    }

    try {
      const response = await fetch(`${this.config.baseUrl}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: this.config.clientId,
          code,
          redirect_uri: this.config.redirectUri,
          code_verifier: storedState.code_verifier
        })
      })

      if (!response.ok) {
        throw new Error(`Token exchange failed: ${response.statusText}`)
      }

      const tokenData = await response.json()
      const token = this.parseTokenResponse(tokenData)
      
      // Store token
      this.storeToken(token)
      this.clearOAuthState(state)
      
      return token
    } catch (error) {
      this.clearOAuthState(state)
      throw error
    }
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshToken(): Promise<QwenAuthToken> {
    const currentToken = this.getStoredToken()
    if (!currentToken?.refresh_token) {
      throw new Error('No refresh token available')
    }

    try {
      const response = await fetch(`${this.config.baseUrl}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: this.config.clientId,
          refresh_token: currentToken.refresh_token
        })
      })

      if (!response.ok) {
        throw new Error(`Token refresh failed: ${response.statusText}`)
      }

      const tokenData = await response.json()
      const token = this.parseTokenResponse(tokenData)
      this.storeToken(token)
      
      return token
    } catch (error) {
      // If refresh fails, clear stored token
      this.clearToken()
      throw error
    }
  }

  /**
   * Get authenticated user info from API
   */
  async fetchUserInfo(): Promise<QwenUser> {
    const token = await this.getValidToken()
    if (!token) {
      throw new Error('Not authenticated')
    }

    const response = await fetch(`${this.config.baseUrl}/api/user`, {
      headers: {
        'Authorization': `Bearer ${token.access_token}`
      }
    })

    if (!response.ok) {
      throw new Error(`Failed to fetch user info: ${response.statusText}`)
    }

    return await response.json()
  }

  /**
   * Get valid access token (refresh if needed)
   */
  async getValidToken(): Promise<QwenAuthToken | null> {
    const token = this.getStoredToken()
    if (!token) {
      return null
    }

    // Check if token is expired (with 5-minute buffer)
    const now = Date.now()
    const expiresAt = (token.created_at + token.expires_in) * 1000 - 300000 // 5 min buffer
    
    if (now >= expiresAt) {
      try {
        return await this.refreshToken()
      } catch (error) {
        console.error('Failed to refresh token:', error)
        return null
      }
    }

    return token
  }

  /**
   * Create authenticated HTTP client
   */
  createApiClient(): AxiosInstance {
    const axios = require('axios') as any
    
    return axios.create({
      baseURL: `${this.config.baseUrl}/api`,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json'
      }
    })
  }

  /**
   * Make authenticated API request
   */
  async makeAuthenticatedRequest<T>(
    client: AxiosInstance, 
    config: any
  ): Promise<AxiosResponse<T>> {
    const token = await this.getValidToken()
    if (!token) {
      throw new Error('Authentication required')
    }

    client.defaults.headers.common['Authorization'] = `Bearer ${token.access_token}`
    return client.request(config)
  }

  /**
   * Sign out user
   */
  signOut(): void {
    this.clearToken()
    this.clearUserInfo()
  }

  /**
   * Check if user is authenticated
   */
  isAuthenticated(): boolean {
    const token = this.getValidToken()
    return token !== null
  }

  /**
   * Get stored user info
   */
  getUserInfo(): QwenUser | null {
    try {
      const stored = localStorage.getItem(this.userStorageKey)
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  }

  /**
   * Store user info
   */
  private storeUserInfo(user: QwenUser): void {
    localStorage.setItem(this.userStorageKey, JSON.stringify(user))
  }

  /**
   * Clear user info
   */
  private clearUserInfo(): void {
    localStorage.removeItem(this.userStorageKey)
  }

  /**
   * Generate PKCE OAuth state
   */
  private async generateOAuthState(): Promise<QwenOAuthState> {
    const state = nanoid()
    const code_verifier = this.generateCodeVerifier()
    const code_challenge = await this.generateCodeChallenge(code_verifier)

    const oauthState: QwenOAuthState = {
      state,
      code_verifier,
      code_challenge,
      redirect_uri: this.config.redirectUri
    }

    // Store state temporarily
    sessionStorage.setItem(`qwen_oauth_${state}`, JSON.stringify(oauthState))
    
    return oauthState
  }

  /**
   * Get stored OAuth state
   */
  private getOAuthState(state: string): QwenOAuthState | null {
    try {
      const stored = sessionStorage.getItem(`qwen_oauth_${state}`)
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  }

  /**
   * Clear OAuth state
   */
  private clearOAuthState(state: string): void {
    sessionStorage.removeItem(`qwen_oauth_${state}`)
  }

  /**
   * Generate code verifier for PKCE
   */
  private generateCodeVerifier(): string {
    const array = new Uint8Array(32)
    crypto.getRandomValues(array)
    return Array.from(array, byte => String.fromCharCode(byte)).join('')
  }

  /**
   * Generate code challenge for PKCE
   */
  private async generateCodeChallenge(verifier: string): Promise<string> {
    const encoder = new TextEncoder()
    const data = encoder.encode(verifier)
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest))
      .map(b => String.fromCharCode(b))
      .join('')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
  }

  /**
   * Parse token response
   */
  private parseTokenResponse(data: any): QwenAuthToken {
    const token: QwenAuthToken = {
      access_token: data.access_token,
      token_type: data.token_type,
      expires_in: data.expires_in,
      refresh_token: data.refresh_token,
      scope: data.scope,
      created_at: Date.now()
    }

    return token
  }

  /**
   * Store token
   */
  private storeToken(token: QwenAuthToken): void {
    localStorage.setItem(this.tokenStorageKey, JSON.stringify(token))
  }

  /**
   * Get stored token
   */
  private getStoredToken(): QwenAuthToken | null {
    try {
      const stored = localStorage.getItem(this.tokenStorageKey)
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  }

  /**
   * Clear token
   */
  private clearToken(): void {
    localStorage.removeItem(this.tokenStorageKey)
  }
}

// Solid Hook for Qwen OAuth
export function useQwenOAuth(config?: QwenConfig) {
  const authManager = () => new QwenOAuthManager(config)
  const [isAuthenticated, setIsAuthenticated] = createSignal(false)
  const [user, setUser] = createSignal<QwenUser | null>(null)
  const [isLoading, setIsLoading] = createSignal(false)

  // Check authentication status on mount
  onMount(() => {
    const manager = authManager()
    if (manager.isAuthenticated()) {
      setIsAuthenticated(true)
      const userInfo = manager.getUserInfo()
      if (userInfo) {
        setUser(userInfo)
      }
    }
  })

  const signIn = async () => {
    setIsLoading(true)
    try {
      const manager = authManager()
      const { url, state } = await manager.generateAuthUrl()
      
      // Open popup window for OAuth
      const popup = window.open(
        url,
        'qwen-oauth',
        'width=500,height=600,scrollbars=yes,resizable=yes'
      )

      if (!popup) {
        throw new Error('Failed to open OAuth popup')
      }

      // Listen for popup close
      const checkClosed = setInterval(() => {
        if (popup.closed) {
          clearInterval(checkClosed)
          setIsLoading(false)
        }
      }, 1000)

      // Listen for message from popup
      const messageListener = async (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return
        
        if (event.data.type === 'QWEN_OAUTH_SUCCESS') {
          const { code, state } = event.data
          await manager.exchangeCodeForToken(code, state)
          const userInfo = await manager.fetchUserInfo()
          setUser(userInfo)
          setIsAuthenticated(true)
          setIsLoading(false)
          popup.close()
        } else if (event.data.type === 'QWEN_OAUTH_ERROR') {
          setIsLoading(false)
          popup.close()
        }
      }

      window.addEventListener('message', messageListener)
      
      // Cleanup
      setTimeout(() => {
        clearInterval(checkClosed)
        window.removeEventListener('message', messageListener)
        setIsLoading(false)
      }, 300000) // 5 minute timeout

    } catch (error) {
      setIsLoading(false)
      throw error
    }
  }

  const signOut = () => {
    const manager = authManager()
    manager.signOut()
    setIsAuthenticated(false)
    setUser(null)
  }

  const createApiClient = () => {
    return authManager().createApiClient()
  }

  return {
    isAuthenticated: () => isAuthenticated(),
    user: () => user(),
    isLoading: () => isLoading(),
    signIn,
    signOut,
    createApiClient
  }
}