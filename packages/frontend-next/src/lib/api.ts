const API_BASE = process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, '') ?? '/api'

const origin = API_BASE === '/api' ? '' : API_BASE.replace(/\/api\/?$/, '')
export function publicUrl(path: string): string {
  if (!path) return ''
  if (path.startsWith('http')) return path
  return `${origin}${path.startsWith('/') ? '' : '/'}${path}`
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('token')
  const isFormData = options.body instanceof FormData
  const headers: Record<string, string> = {}
  if (!isFormData) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${API_BASE}${endpoint}`, { ...options, headers })
  } catch {
    throw new Error(SERVICE_UNAVAILABLE_MESSAGE)
  }

  if (!res.ok) throw new Error(await apiErrorMessage(res))

  return res.json()
}

const STATUS_MESSAGES: Record<number, string> = {
  400: 'Some information is missing or invalid. Please review the form and try again.',
  401: 'Your session has expired. Please sign in again.',
  403: 'You do not have permission to perform this action.',
  404: 'The requested record could not be found.',
  409: 'This change conflicts with existing data. Refresh and try again.',
  413: 'The selected file or request is too large.',
  422: 'The submitted information could not be accepted. Please review the form.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'The server could not complete this action. Please try again or contact support.',
  502: 'The service is temporarily unavailable. Please try again shortly.',
  503: 'The service is temporarily unavailable. Please try again shortly.',
}

const SERVICE_UNAVAILABLE_MESSAGE = 'The BizForce service is temporarily unavailable. Please try again in a few minutes.'

const SERVER_DOWN_PATTERNS = [
  /\bprisma\b/i,
  /invalid\s*`prisma\./i,
  /authentication\s+failed\s+against\s+database/i,
  /could\s+not\s+(connect|reach)\s+(the\s+)?(database|server)/i,
  /database\s+(is\s+|server\s+)?(down|unreachable|unavailable)/i,
  /connection\s+refused/i,
  /connection\s+(timed\s*out|reset)/i,
  /server\s+has\s+closed\s+the\s+connection/i,
  /econnrefused/i,
  /etimedout/i,
  /enotfound/i,
  /getaddrinfo/i,
  /sqlstate/i,
  /socket\s+hang\s+up/i,
]

function friendlyServerError(message: string): string {
  return SERVER_DOWN_PATTERNS.some((pattern) => pattern.test(message)) ? SERVICE_UNAVAILABLE_MESSAGE : message
}

export async function apiErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.clone().json()
    const message = body?.error || body?.message || body?.details
    if (typeof message === 'string' && message.trim()) return friendlyServerError(message.trim())
    if (Array.isArray(body?.errors) && body.errors.length) {
      return body.errors.map((item: any) => item?.message || item?.error || String(item)).filter(Boolean).map(friendlyServerError).join('; ')
    }
  } catch {
    try {
      const value = (await res.text()).trim()
      if (value && !value.startsWith('<')) return friendlyServerError(value.slice(0, 500))
    } catch {}
  }
  return STATUS_MESSAGES[res.status] || `The request could not be completed (error ${res.status}). Please try again.`
}

async function openAuthenticatedFile(endpoint: string, fileName?: string): Promise<void> {
  const token = localStorage.getItem('token')
  const preview = !fileName ? window.open('', '_blank') : null
  try {
    const res = await fetch(`${API_BASE}${endpoint}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
    if (!res.ok) {
      let message = `Download failed (${res.status})`
      try { const body = await res.json(); message = body.error || message } catch {}
      throw new Error(message)
    }
    const contentType = res.headers.get('content-type') || ''
    if (!fileName && preview && contentType.includes('text/html')) {
      const html = await res.text()
      preview.document.open()
      preview.document.write(html)
      preview.document.close()
      return
    }
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    if (fileName) {
      const a = document.createElement('a'); a.href = url; a.download = fileName
      document.body.appendChild(a); a.click(); a.remove()
    } else if (preview) preview.location.href = url
    else window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch (error) {
    preview?.close()
    throw error
  }
}

export const api = {
  whatsappStatus: (scope: string) => request<any>(`/whatsapp/${scope}`),
  whatsappConnect: (scope: string) => request<any>(`/whatsapp/${scope}/connect`, { method: 'POST' }),
  whatsappDisconnect: (scope: string) => request<any>(`/whatsapp/${scope}`, { method: 'DELETE' }),
  whatsappPreferences: (scope: string, data: any) => request<any>(`/whatsapp/${scope}/preferences`, { method: 'PUT', body: JSON.stringify(data) }),
  whatsappTest: (scope: string, phone: string) => request<any>(`/whatsapp/${scope}/test`, { method: 'POST', body: JSON.stringify({ phone }) }),
  whatsappMessages: (scope: string) => request<any>(`/whatsapp/${scope}/messages`),
  whatsappSend: (scope: string, data: any) => request<any>(`/whatsapp/${scope}/messages`, { method: 'POST', body: JSON.stringify(data) }),
  whatsappCancel: (scope: string, id: string) => request<any>(`/whatsapp/${scope}/messages/${id}`, { method: 'DELETE' }),
  openAuthenticatedFile,
  login: (email: string, password: string) =>
    request<{ token: string; user: any; requires2FA?: boolean; challenge?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  login2fa: (challenge: string, code: string) =>
    request<{ token: string; user: any }>('/auth/login/2fa', {
      method: 'POST',
      body: JSON.stringify({ challenge, code }),
    }),

  ssoInit: (email: string, companyId?: string) =>
    request<{ redirectUrl: string }>('/auth/sso/init', {
      method: 'POST',
      body: JSON.stringify({ email, companyId }),
    }),

  getSocialProviders: () =>
    request<{ google: boolean; facebook: boolean }>('/auth/providers'),

  getSocialLoginConfig: () =>
    request<{ google: { clientID: string; clientSecret: string; google: boolean }; facebook: { clientID: string; clientSecret: string; facebook: boolean } }>('/auth/config'),

  saveSocialLoginConfig: (data: any) =>
    request<{ ok: boolean }>('/auth/config', { method: 'PUT', body: JSON.stringify(data) }),

  orgRegister: (data: { userName: string; email: string; firstName: string; lastName: string; password: string; companyName: string }) =>
    request<{ needsVerification: boolean; verificationId: string; email: string; delivered: boolean }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  verifyRegister: (verificationId: string, code: string) =>
    request<{ token: string; user: any }>('/auth/register/verify', {
      method: 'POST',
      body: JSON.stringify({ verificationId, code }),
    }),

  resendRegisterCode: (verificationId: string) =>
    request<{ needsVerification: boolean; verificationId: string; email: string; delivered: boolean }>('/auth/register/resend', {
      method: 'POST',
      body: JSON.stringify({ verificationId }),
    }),

  register: (data: { userName: string; email: string; firstName: string; lastName: string; password: string }) =>
    request<{ token: string; user: any }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getMe: () => request<any>('/auth/me'),

  updateMe: (data: any) =>
    request<any>('/auth/me', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  completeOnboarding: () =>
    request<any>('/auth/me/onboarding', { method: 'PUT', body: JSON.stringify({}) }),

  resetOnboarding: () =>
    request<any>('/auth/me/onboarding/reset', { method: 'PUT', body: JSON.stringify({}) }),

  completeQuickStart: (prefs: { language?: string; timezone?: string; dateFormat?: string }) =>
    request<any>('/auth/me/quickstart', { method: 'PUT', body: JSON.stringify(prefs) }),

  logout: (token: string) =>
    request<any>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { Authorization: `Bearer ${token}` },
    }),

  logoutAllDevices: () =>
    request<{ success: boolean }>('/auth/logout-all', { method: 'POST', body: JSON.stringify({}) }),

  adminLogoutAllDevices: (userId: string) =>
    request<{ success: boolean }>(`/users/${userId}/logout-all`, { method: 'POST', body: JSON.stringify({}) }),

  getCompany: () => request<any>('/company'),

  updateCompany: (data: any) =>
    request<any>('/company', { method: 'PUT', body: JSON.stringify(data) }),

  list: (module: string, params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[]; pagination: any }>(`/${module}${qs}`)
  },

  listAll: (module: string, params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[] }>(`/${module}/all${qs}`)
  },

  get: (module: string, id: string) => request<any>(`/${module}/${id}`),

  forgotPassword: (email: string) =>
    request<{ message: string; email?: string; delivered?: boolean; alreadySent?: boolean }>('/auth/forgot-password', {
      method: 'POST', body: JSON.stringify({ email })
    }),

  resetPassword: (token: string, password: string) =>
    request<{ message: string }>('/auth/reset-password', {
      method: 'POST', body: JSON.stringify({ token, password })
    }),

  create: (module: string, data: any) =>
    request<any>(`/${module}`, { method: 'POST', body: JSON.stringify(data) }),

  update: (module: string, id: string, data: any) =>
    request<any>(`/${module}/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  delete: (module: string, id: string) =>
    request<any>(`/${module}/${id}`, { method: 'DELETE' }),

  restore: (module: string, id: string) =>
    request<any>(`/${module}/${id}/restore`, { method: 'PUT' }),

  // RBAC
  getRoleTree: () => request<{ data: any[] }>('/roles/tree'),

  getRolePermissions: (roleId: string) =>
    request<{ data: any[] }>(`/roles/${roleId}/permissions`),

  updateRolePermissions: (roleId: string, permissions: any[]) =>
    request<any>(`/roles/${roleId}/permissions`, {
      method: 'PUT', body: JSON.stringify({ permissions })
    }),

  listGroups: () => request<{ data: any[] }>('/usergroups'),

  createGroup: (data: any) =>
    request<any>('/usergroups', { method: 'POST', body: JSON.stringify(data) }),

  updateGroup: (id: string, data: any) =>
    request<any>(`/usergroups/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteGroup: (id: string) =>
    request<any>(`/usergroups/${id}`, { method: 'DELETE' }),

  addGroupMember: (groupId: string, userId: string) =>
    request<any>(`/usergroups/${groupId}/members`, {
      method: 'POST', body: JSON.stringify({ userId })
    }),

  removeGroupMember: (groupId: string, userId: string) =>
    request<any>(`/usergroups/${groupId}/members/${userId}`, { method: 'DELETE' }),

  uploadFile: (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    return request<{ fileName: string; storedName: string; path: string }>('/upload', {
      method: 'POST', body: formData
    })
  },

  uploadLogo: (file: File) => {
    const formData = new FormData()
    formData.append('logo', file)
    return request<{ fileName: string; storedName: string; path: string }>('/upload/logo', {
      method: 'POST', body: formData
    })
  },

  // Generic fetch for custom endpoints
  request: <T = any>(endpoint: string, options: RequestInit = {}) => request<T>(endpoint, options),

  // Super admin
  adminSearch: (q: string) => request<{ data: { companies: any[]; users: any[] } }>(`/admin/search?q=${encodeURIComponent(q)}`),
  adminGetLogs: (params: { level?: string; q?: string; limit?: number }) => {
    const sp = new URLSearchParams()
    if (params.level) sp.set('level', params.level)
    if (params.q) sp.set('q', params.q)
    if (params.limit) sp.set('limit', String(params.limit))
    const qs = sp.toString()
    return request<{ data: any[] }>(`/admin/logs${qs ? `?${qs}` : ''}`)
  },
  adminSystemHealth: () => request<{ data: any }>('/admin/system-health'),
  adminClearLogs: () => request<{ success: boolean }>('/admin/logs', { method: 'DELETE' }),
  adminListCompanies: () => request<{ data: any[] }>('/admin/companies'),
  adminRecentCompanies: (limit = 10, since?: string) => {
    const qs = new URLSearchParams({ limit: String(limit) })
    if (since) qs.set('since', since)
    return request<{ data: any[] }>(`/admin/companies/recent?${qs}`)
  },
  adminGetCompany: (id: string) => request<any>(`/admin/companies/${id}`),
  adminListUsers: () => request<{ data: any[] }>('/admin/users'),
  superAdminLogoutUser: (userId: string) => request<{ success: boolean }>(`/admin/users/${userId}/logout-all`, { method: 'POST', body: JSON.stringify({}) }),
  superAdminLogoutCompany: (companyId: string) => request<{ success: boolean; count: number; message: string }>(`/admin/companies/${companyId}/logout-all`, { method: 'POST', body: JSON.stringify({}) }),
  adminToggleCompany: (id: string) => request<any>(`/admin/companies/${id}/toggle`, { method: 'PUT' }),
  adminIssueCompanyTrial: (id: string, data: { days: number; userLimit?: number; contactLimit?: number }) => request<any>(`/admin/companies/${id}/trial`, { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateCompanySubscription: (id: string, data: any) => request<any>(`/admin/companies/${id}/subscription`, { method: 'PUT', body: JSON.stringify(data) }),
  adminListSubscriptionModels: () => request<{ data: any[] }>('/admin/subscription-models'),
  adminCreateSubscriptionModel: (data: any) => request<any>('/admin/subscription-models', { method: 'POST', body: JSON.stringify(data) }),
  adminUpdateSubscriptionModel: (id: string, data: any) => request<any>(`/admin/subscription-models/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  adminDeleteSubscriptionModel: (id: string) => request<any>(`/admin/subscription-models/${id}`, { method: 'DELETE' }),
  adminCreateUser: (data: { userName: string; email: string; firstName: string; lastName: string; password: string; companyId: string; isAdmin?: boolean; roleId?: string; phone?: string; department?: string; title?: string }) =>
    request<any>('/admin/users', { method: 'POST', body: JSON.stringify(data) }),
  adminCompanyRoles: (companyId: string) => request<{ data: any[] }>(`/admin/companies/${companyId}/roles`),

  listAgents: () => request<{ data: any[] }>('/agents'),
  createAgent: (data: any) => request<any>('/agents', { method: 'POST', body: JSON.stringify(data) }),
  updateAgent: (id: string, data: any) => request<any>(`/agents/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAgent: (id: string) => request<any>(`/agents/${id}`, { method: 'DELETE' }),
  toggleAgent: (id: string) => request<any>(`/agents/${id}/toggle`, { method: 'PUT' }),
  adminLoginHistory: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[]; pagination: any }>(`/admin/login-history${qs}`)
  },

  // ---- Settings ----
  getSubscription: () => request<any>('/settings/subscription'),
  getOrgSettings: () => request<any>('/settings'),
  getPreferences: () => request<any>('/settings/preferences'),
  getFavoriteModules: () => request<{ data: string[]; configured: boolean }>('/auth/me/favorites'),
  updateFavoriteModules: (modules: string[]) => request<{ data: string[] }>('/auth/me/favorites', { method: 'PUT', body: JSON.stringify({ modules }) }),
  updateOrgSettings: (settings: any) =>
    request<any>('/settings', { method: 'PUT', body: JSON.stringify({ settings }) }),

  getGlobalSettings: () => request<any>('/admin/settings'),
  updateGlobalSettings: (settings: any) =>
    request<any>('/admin/settings', { method: 'PUT', body: JSON.stringify({ settings }) }),

  getPicklists: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[] }>(`/settings/picklists${qs}`)
  },
  getAllPicklists: (module?: string) => {
    const qs = module ? `?module=${encodeURIComponent(module)}` : ''
    return request<{ data: Record<string, Record<string, string[]>> }>(`/settings/picklists/all${qs}`)
  },
  createPicklistOption: (data: any) =>
    request<any>('/settings/picklists', { method: 'POST', body: JSON.stringify(data) }),
  updatePicklistOption: (id: string, data: any) =>
    request<any>(`/settings/picklists/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePicklistOption: (id: string) =>
    request<any>(`/settings/picklists/${id}`, { method: 'DELETE' }),
  reorderPicklists: (ids: string[]) =>
    request<any>('/settings/picklists/reorder', { method: 'POST', body: JSON.stringify({ ids }) }),

  getCustomFields: (module?: string) => {
    const qs = module ? `?module=${encodeURIComponent(module)}` : ''
    return request<{ data: any[] }>(`/settings/custom-fields${qs}`)
  },
  createCustomField: (data: any) =>
    request<any>('/settings/custom-fields', { method: 'POST', body: JSON.stringify(data) }),
  updateCustomField: (id: string, data: any) =>
    request<any>(`/settings/custom-fields/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCustomField: (id: string) =>
    request<any>(`/settings/custom-fields/${id}`, { method: 'DELETE' }),

  getSettingsModules: () => request<{ data: any[] }>('/settings/modules'),
  getMenuModules: () => request<{ data: any[] }>('/settings/modules/menu'),
  updateModule: (name: string, data: any) =>
    request<any>(`/settings/modules/${name}`, { method: 'PUT', body: JSON.stringify(data) }),

  getSharingRules: () => request<{ data: any[] }>('/settings/sharing-rules'),
  updateSharingRule: (moduleName: string, data: any) =>
    request<any>(`/settings/sharing-rules/${moduleName}`, { method: 'PUT', body: JSON.stringify(data) }),

  getProfiles: () => request<{ data: any[] }>('/settings/profiles'),
  createProfile: (data: any) =>
    request<any>('/settings/profiles', { method: 'POST', body: JSON.stringify(data) }),
  updateProfile: (id: string, data: any) =>
    request<any>(`/settings/profiles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteProfile: (id: string) => request<any>(`/settings/profiles/${id}`, { method: 'DELETE' }),
  applyProfile: (id: string) =>
    request<any>(`/settings/profiles/${id}/apply`, { method: 'POST' }),

  getAutomationStats: () => request<{ data: any }>('/automation/stats'),
  getWorkflows: () => request<{ data: any[] }>('/settings/workflows'),
  createWorkflow: (data: any) =>
    request<any>('/settings/workflows', { method: 'POST', body: JSON.stringify(data) }),
  updateWorkflow: (id: string, data: any) =>
    request<any>(`/settings/workflows/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteWorkflow: (id: string) => request<any>(`/settings/workflows/${id}`, { method: 'DELETE' }),
  testWorkflow: (id: string) =>
    request<any>(`/workflows/${id}/test`, { method: 'POST' }),
  getWorkflowLogs: (id: string) =>
    request<{ data: any[] }>(`/workflows/${id}/logs`),

  getScheduledTasks: () => request<{ data: any[] }>('/settings/cron'),
  createScheduledTask: (data: any) =>
    request<any>('/settings/cron', { method: 'POST', body: JSON.stringify(data) }),
  updateScheduledTask: (id: string, data: any) =>
    request<any>(`/settings/cron/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteScheduledTask: (id: string) => request<any>(`/settings/cron/${id}`, { method: 'DELETE' }),
  runScheduledTask: (id: string) =>
    request<any>(`/settings/cron/${id}/run`, { method: 'POST' }),

  getWebforms: () => request<{ data: any[] }>('/settings/webforms'),
  createWebform: (data: any) =>
    request<any>('/settings/webforms', { method: 'POST', body: JSON.stringify(data) }),
  updateWebform: (id: string, data: any) =>
    request<any>(`/settings/webforms/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteWebform: (id: string) => request<any>(`/settings/webforms/${id}`, { method: 'DELETE' }),
  regenerateWebformToken: (id: string) =>
    request<any>(`/settings/webforms/${id}/token`, { method: 'POST' }),

  getNotifications: () => request<{ data: any[] }>('/settings/notifications'),
  markNotificationRead: (id: string) =>
    request<any>(`/settings/notifications/${id}/read`, { method: 'PUT' }),
  markAllNotificationsRead: () =>
    request<any>('/settings/notifications/read-all', { method: 'PUT' }),

  getChatUsers: () => request<{ data: any[] }>('/chat/users'),
  getChatConversations: () => request<{ data: any[] }>('/chat/conversations'),
  createChatConversation: (data: any) =>
    request<any>('/chat/conversations', { method: 'POST', body: JSON.stringify(data) }),
  getChatMessages: (id: string, after?: string) =>
    request<{ data: any[] }>(`/chat/conversations/${id}/messages${after ? `?after=${after}` : ''}`),
  sendChatMessage: (id: string, body: string, files?: File[]) => {
    if (files && files.length > 0) {
      const fd = new FormData()
      fd.append('body', body)
      files.forEach(f => fd.append('files', f))
      const token = localStorage.getItem('token')
      return fetch(`${API_BASE}/chat/conversations/${id}/messages`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      }).then(async r => { if (!r.ok) throw new Error(await apiErrorMessage(r)); return r.json() })
    }
    return request<any>(`/chat/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ body }) })
  },
  markChatRead: (id: string) =>
    request<any>(`/chat/conversations/${id}/read`, { method: 'POST' }),
  addChatMembers: (id: string, userIds: string[]) =>
    request<any>(`/chat/conversations/${id}/members`, { method: 'POST', body: JSON.stringify({ participantIds: userIds }) }),
  removeChatMember: (id: string, userId: string) =>
    request<any>(`/chat/conversations/${id}/members/${userId}`, { method: 'DELETE' }),
  leaveChatConversation: (id: string) =>
    request<any>(`/chat/conversations/${id}`, { method: 'DELETE' }),

  getActiveAnnouncements: () => request<{ data: any[] }>('/settings/announcements/active'),
  getAnnouncements: () => request<{ data: any[] }>('/settings/announcements'),
  createAnnouncement: (data: any) =>
    request<any>('/settings/announcements', { method: 'POST', body: JSON.stringify(data) }),
  updateAnnouncement: (id: string, data: any) =>
    request<any>(`/settings/announcements/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteAnnouncement: (id: string) => request<any>(`/settings/announcements/${id}`, { method: 'DELETE' }),

  getHolidays: () => request<{ data: any[] }>('/settings/holidays'),
  createHoliday: (data: any) =>
    request<any>('/settings/holidays', { method: 'POST', body: JSON.stringify(data) }),
  updateHoliday: (id: string, data: any) =>
    request<any>(`/settings/holidays/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteHoliday: (id: string) => request<any>(`/settings/holidays/${id}`, { method: 'DELETE' }),

  getCalendar: (from: string, to: string, kind?: 'event' | 'todo') =>
    request<{ data: any[] }>(`/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${kind ? `&kind=${kind}` : ''}`),
  getCalendarUsers: () => request<{ data: any[]; groups: any[] }>('/calendar/users/active'),
  getUpcomingActivities: (limit?: number) =>
    request<{ data: any[] }>(`/calendar/upcoming${limit ? `?limit=${limit}` : ''}`),
  createCalendarActivity: (data: any) =>
    request<any>('/calendar', { method: 'POST', body: JSON.stringify(data) }),
  updateCalendarActivity: (id: string, data: any) =>
    request<any>(`/calendar/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCalendarActivity: (id: string) => request<any>(`/calendar/${id}`, { method: 'DELETE' }),

  getDashboardConfig: () => request<{ config: any }>('/auth/me/dashboard'),
  dashboardAssignees: () => request<{ data: any[]; groups: any[] }>('/dashboard/assignees'),
  updateDashboardConfig: (config: any) =>
    request<any>('/auth/me/dashboard', { method: 'PUT', body: JSON.stringify({ config }) }),

  getAudit: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[]; pagination: any }>(`/settings/audit${qs}`)
  },

  getLoginHistory: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{ data: any[]; pagination: any }>(`/settings/login-history${qs}`)
  },

  getSystemBackups: () => request<{ config: any; data: any[] }>('/admin/backups'),
  updateSystemBackupConfig: (config: any) => request<{ config: any; message: string }>('/admin/backups/config', { method: 'PUT', body: JSON.stringify(config) }),
  runSystemBackup: async () => {
    try {
      return await request<{ backup: any; message: string }>('/admin/backups/run', { method: 'POST' })
    } catch (error: any) {
      if (!String(error?.message || '').includes('(404)')) throw error
      return request<{ backup: any; message: string }>('/admin/backups/create', { method: 'POST' })
    }
  },
  emailSystemBackup: (fileName: string, emailTo: string) => request<{ message: string }>(`/admin/backups/${encodeURIComponent(fileName)}/email`, { method: 'POST', body: JSON.stringify({ emailTo }) }),
  downloadSystemBackup: (fileName: string) => openAuthenticatedFile(`/admin/backups/${encodeURIComponent(fileName)}/download`, fileName),

  exportModule: async (moduleName: string, format: 'csv' | 'json'): Promise<{ ok: boolean; error?: string }> => {
    const token = localStorage.getItem('token')
    try {
      const res = await fetch(`${API_BASE}/settings/export/${moduleName}?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) {
        let msg = `Export failed (${res.status})`
        try {
          const body = await res.json()
          msg = body.error || msg
        } catch {}
        throw new Error(msg)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${moduleName}.${format}`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message || 'Export failed' }
    }
  },

  importModule: (moduleName: string, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    return request<{ success: boolean; created: number; updated?: number; skipped?: number; failed: number; total: number; importedModule?: string; errors?: { row: number; error: string }[] }>(`/settings/import/${moduleName}`, {
      method: 'POST', body: formData
    })
  },
  importModuleRows: (moduleName: string, rows: any[], options: { matchField?: string; updateExisting?: boolean }) =>
    request<{ success: boolean; created: number; updated: number; failed: number; total: number; errors: { row: number; error: string }[] }>(`/settings/import/${moduleName}/rows`, {
      method: 'POST', body: JSON.stringify({ rows, options }),
    }),

  testSmtp: (cfg: any) =>
    request<any>('/settings/smtp/test', { method: 'POST', body: JSON.stringify(cfg) }),
  sendEmail: (data: any) =>
    request<any>('/settings/email/send', { method: 'POST', body: JSON.stringify(data) }),

  get2faSetup: () => request<any>('/settings/2fa/setup'),
  enable2fa: (code: string) =>
    request<any>('/settings/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) }),
  disable2fa: (data: any) =>
    request<any>('/settings/2fa/disable', { method: 'POST', body: JSON.stringify(data) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<any>('/settings/password/change', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),

  getSequenceNumbers: () => request<{ data: any[] }>('/settings/sequence-numbers'),
  updateSequenceNumber: (moduleName: string, data: any) =>
    request<any>(`/settings/sequence-numbers/${moduleName}`, { method: 'PUT', body: JSON.stringify(data) }),

  // ---- Tags (company-scoped) ----
  getTags: (params?: { module?: string; recordId?: string; includeAssignments?: string }) => request<{ data: any[] }>(`/settings/tags${params ? `?${new URLSearchParams(params as Record<string, string>)}` : ''}`),
  createTag: (data: any) =>
    request<any>('/settings/tags', { method: 'POST', body: JSON.stringify(data) }),
  updateTag: (id: string, data: { name: string; color?: string | null }) =>
    request<any>(`/settings/tags/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTag: (id: string) => request<any>(`/settings/tags/${id}`, { method: 'DELETE' }),

  // ---- Custom views ----
  getCustomViews: (moduleName: string) => request<{ data: any[] }>(`/settings/customviews/${moduleName}`),
  createCustomView: (moduleName: string, data: any) =>
    request<any>('/settings/customviews', { method: 'POST', body: JSON.stringify({ ...data, moduleName }) }),
  updateCustomView: (id: string, data: any) =>
    request<any>(`/settings/customviews/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCustomView: (id: string) =>
    request<any>(`/settings/customviews/${id}`, { method: 'DELETE' }),

  // ---- Scorecards ----
  getScorecards: () => request<{ data: any[] }>('/scorecards'),
  createScorecard: (data: any) => request<any>('/scorecards', { method: 'POST', body: JSON.stringify(data) }),
  updateScorecard: (id: string, data: any) => request<any>(`/scorecards/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteScorecard: (id: string) => request<any>(`/scorecards/${id}`, { method: 'DELETE' }),

  // ---- Report schedules ----
  getReportSchedules: () => request<{ data: any[] }>('/report-schedules'),
  createReportSchedule: (data: any) => request<any>('/report-schedules', { method: 'POST', body: JSON.stringify(data) }),
  updateReportSchedule: (id: string, data: any) => request<any>(`/report-schedules/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteReportSchedule: (id: string) => request<any>(`/report-schedules/${id}`, { method: 'DELETE' }),

  // ---- Related lists ----
  getRelatedLists: () => request<{ data: any[] }>('/related-lists'),
  createRelatedList: (data: any) => request<any>('/related-lists', { method: 'POST', body: JSON.stringify(data) }),
  deleteRelatedList: (id: string) => request<any>(`/related-lists/${id}`, { method: 'DELETE' }),

  // ---- Admin data tools (user profiles, attachments) ----
  getUserProfiles: () => request<{ data: any[] }>('/admin-data/user-profiles'),
  getAttachments: () => request<{ data: any[] }>('/admin-data/attachments'),
  deleteAttachment: (id: string) => request<any>(`/admin-data/attachments/${id}`, { method: 'DELETE' }),

  // ---- SAML SSO ----
  getSsoConfig: () => request<{ data: any | null; enterprise: boolean }>('/settings/sso'),
  saveSsoConfig: (data: any) => request<any>('/settings/sso', { method: 'PUT', body: JSON.stringify(data) }),

  // ---- Report export (printable HTML) ----
  exportReport: async (report: any, rows: any[]): Promise<{ ok: boolean; error?: string }> => {
    const token = localStorage.getItem('token')
    try {
      const res = await fetch(`${API_BASE}/reports/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...report, rows, format: 'pdf' }),
      })
      if (!res.ok) {
        let msg = `Export failed (${res.status})`
        try { const b = await res.json(); msg = b.error || msg } catch {}
        throw new Error(msg)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const w = window.open()
      if (w) { w.document.open(); w.document.write('Loading report…'); w.location.href = url }
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message || 'Export failed' }
    }
  },
  exportReportCsv: async (report: any, rows: any[]): Promise<{ ok: boolean; error?: string }> => {
    const token = localStorage.getItem('token')
    try {
      const res = await fetch(`${API_BASE}/reports/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...report, rows, format: 'csv' }),
      })
      if (!res.ok) {
        let msg = `Export failed (${res.status})`
        try { const b = await res.json(); msg = b.error || msg } catch {}
        throw new Error(msg)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${(report.name || 'report').replace(/[^a-zA-Z0-9-_]/g, '_')}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      return { ok: true }
    } catch (e: any) {
      return { ok: false, error: e.message || 'Export failed' }
    }
  },

  // ---- Record detail ----
  record: (module: string, id: string) => ({
    activities: () => request<{ data: any[] }>(`/records/${module}/${id}/activities`),
    createActivity: (data: any) =>
      request<any>(`/records/${module}/${id}/activities`, { method: 'POST', body: JSON.stringify(data) }),
    emails: () => request<{ data: any[] }>(`/records/${module}/${id}/emails`),
    createEmail: (data: any) =>
      request<any>(`/records/${module}/${id}/emails`, { method: 'POST', body: JSON.stringify(data) }),
    documents: () => request<{ data: any[] }>(`/records/${module}/${id}/documents`),
    createDocument: (data: any) =>
      request<any>(`/records/${module}/${id}/documents`, { method: 'POST', body: JSON.stringify(data) }),
    comments: () => request<{ data: any[] }>(`/records/${module}/${id}/comments`),
    createComment: (data: any) =>
      request<any>(`/records/${module}/${id}/comments`, { method: 'POST', body: JSON.stringify(data) }),
    updates: (limit?: number) =>
      request<{ data: any[] }>(`/records/${module}/${id}/updates${limit ? `?limit=${limit}` : ''}`),
    followers: () => request<{ data: any[]; isFollowing: boolean }>(`/records/${module}/${id}/followers`),
    follow: () => request<any>(`/records/${module}/${id}/follow`, { method: 'POST' }),
    unfollow: () => request<any>(`/records/${module}/${id}/follow`, { method: 'DELETE' }),
    related: (relatedModule: string) =>
      request<{ data: any[] }>(`/records/${module}/${id}/related/${relatedModule}`),
    linkProducts: (products: { productId: string; qty?: number; listPrice?: number }[]) =>
      request<any>(`/records/${module}/${id}/products`, { method: 'POST', body: JSON.stringify({ products }) }),
    updateLinkedProduct: (productId: string, data: { qty?: number; listPrice?: number }) =>
      request<any>(`/records/${module}/${id}/products/${productId}`, { method: 'PUT', body: JSON.stringify(data) }),
    unlinkProduct: (productId: string) =>
      request<any>(`/records/${module}/${id}/products/${productId}`, { method: 'DELETE' }),
    linkServices: (services: { serviceId: string; qty?: number; listPrice?: number }[]) =>
      request<any>(`/records/${module}/${id}/services`, { method: 'POST', body: JSON.stringify({ services }) }),
    updateLinkedService: (serviceId: string, data: { qty?: number; listPrice?: number }) =>
      request<any>(`/records/${module}/${id}/services/${serviceId}`, { method: 'PUT', body: JSON.stringify(data) }),
    unlinkService: (serviceId: string) =>
      request<any>(`/records/${module}/${id}/services/${serviceId}`, { method: 'DELETE' }),
    linkDocuments: (documentIds: string[]) =>
      request<any>(`/records/${module}/${id}/documents/link`, { method: 'POST', body: JSON.stringify({ documentIds }) }),
    unlinkDocument: (documentId: string) =>
      request<any>(`/records/${module}/${id}/documents/${documentId}`, { method: 'DELETE' }),
    setCampaign: (campaignId: string | null) =>
      request<any>(`/records/${module}/${id}/campaign`, { method: 'PUT', body: JSON.stringify({ campaignId }) }),
  }),

  deleteComment: (id: string) => request<any>(`/records/comments/${id}`, { method: 'DELETE' }),
  updateRecordActivity: (id: string, data: any) =>
    request<any>(`/records/activities/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRecordActivity: (id: string) => request<any>(`/records/activities/${id}`, { method: 'DELETE' }),
  deleteRecordDocument: (id: string) => request<any>(`/records/documents/${id}`, { method: 'DELETE' }),

  // ---- Lead conversion ----
  getLeadConversionInfo: (id: string) =>
    request<any>(`/leads/${id}/conversion-info`),
  convertLead: (id: string, data: any) =>
    request<any>(`/leads/${id}/convert`, { method: 'POST', body: JSON.stringify(data) }),

  // ---- Close Opportunity as Won ----
  closeAsWon: (id: string, data?: { createAccount?: boolean; createContact?: boolean }) =>
    request<any>(`/potentials/${id}/close-as-won`, { method: 'POST', body: JSON.stringify(data || {}) }),

  // ---- Forecast ----
  getForecast: (range?: string) =>
    request<{ data: any }>(`/forecast/opportunities${range ? `?range=${range}` : ''}`),
  recalculateForecast: () =>
    request<any>('/forecast/recalculate', { method: 'POST', body: JSON.stringify({}) }),

  // ---- Duplicate & Merge ----
  getDuplicates: (module: string, id: string) =>
    request<{ data: any[] }>(`/${module}/${id}/duplicates`),
  mergeRecords: (module: string, id: string, targetId: string, keepFields?: string[]) =>
    request<any>(`/${module}/${id}/merge`, { method: 'POST', body: JSON.stringify({ targetId, keepFields: keepFields || [] }) }),

  // ---- Recycle bin ----
  getTrashModules: () => request<{ data: any[] }>('/trash'),
  getTrashRecords: (moduleName: string) => request<{ data: any[]; label: string }>(`/trash/${moduleName}`),
  restoreTrash: (moduleName: string, id: string) =>
    request<any>('/trash/restore', { method: 'POST', body: JSON.stringify({ moduleName, id }) }),
  purgeTrash: (moduleName: string, id: string) =>
    request<any>(`/trash/${moduleName}/${id}`, { method: 'DELETE' }),

  // ---- Recurring invoices ----
  generateRecurringInvoice: (id: string) =>
    request<any>(`/recurringinvoices/${id}/generate`, { method: 'POST', body: JSON.stringify({}) }),
  getUpcomingRecurring: () => request<{ data: any[] }>('/recurringinvoices/upcoming'),

  // ---- Invoice payments (Receipts) ----
  getInvoicePayments: (invoiceId: string) => request<{ data: any[]; total: number }>(`/invoices/${invoiceId}/payments`),
  addInvoicePayment: (invoiceId: string, data: any) =>
    request<any>(`/invoices/${invoiceId}/payments`, { method: 'POST', body: JSON.stringify(data) }),
  getInvoiceReceipt: (invoiceId: string, receiptId: string) => request<any>(`/invoices/${invoiceId}/receipts/${receiptId}`),
  getInvoiceReceiptVoucher: (invoiceId: string, receiptId: string) => request<any>(`/invoices/${invoiceId}/receipts/${receiptId}/voucher`),
  updateInvoiceReceiptStatus: (invoiceId: string, receiptId: string, status: string) =>
    request<any>(`/invoices/${invoiceId}/receipts/${receiptId}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  updateInvoiceReceipt: (invoiceId: string, receiptId: string, amount: number, method: string, reference: string, notes: string) =>
    request<any>(`/invoices/${invoiceId}/receipts/${receiptId}`, { method: 'PUT', body: JSON.stringify({ amount, method, reference, notes }) }),
  getInvoiceBalance: (invoiceId: string) => request<any>(`/invoices/${invoiceId}/balance`),

  // ---- Purchase Order payments ----
  getPOPayments: (poId: string) => request<{ data: any[]; total: number }>(`/purchaseorders/${poId}/payments`),
  addPOPayment: (poId: string, data: any) =>
    request<any>(`/purchaseorders/${poId}/payments`, { method: 'POST', body: JSON.stringify(data) }),
  getPOBalance: (poId: string) => request<any>(`/purchaseorders/${poId}/balance`),

  // ---- Purchase Receipts (moved from invoices module) ----
  getPurchaseReceipts: (poId: string) => request<{ data: any[] }>(`/purchaseorders/${poId}/receipts`),
  getPurchaseReceipt: (poId: string, receiptId: string) => request<any>(`/purchaseorders/${poId}/receipts/${receiptId}`),
  addPurchaseReceipt: (poId: string, amount: number, paymentDate: string, method: string, reference: string, notes: string, status?: string) =>
    request<any>(`/purchaseorders/${poId}/receipts`, { method: 'POST', body: JSON.stringify({ amount, paymentDate, method, reference, notes, status }) }),
  getPurchaseReceiptVoucher: (poId: string, receiptId: string) => request<any>(`/purchaseorders/${poId}/receipts/${receiptId}/voucher`),
  updatePurchaseReceiptStatus: (poId: string, receiptId: string, status: string) =>
    request<any>(`/purchaseorders/${poId}/receipts/${receiptId}/status`, { method: 'PUT', body: JSON.stringify({ status }) }),
  updatePurchaseReceipt: (poId: string, receiptId: string, amount: number, method: string, reference: string, notes: string) =>
/\/ ---- Standalone Receipts (not tied to invoices) ----
/\/ get all receipts
/\/ get receipt by id
/\/ create receipt
/\/ update receipt status
/\/ get all receipts
  getAllReceipts: (companyId: string) => request<{ data: any[] }>(`/api/receipts?companyId=${companyId}`),/\/ get receipt by id
  getReceiptById: (receiptId: string) => request<any>(`/api/receipts/${receiptId}`),/\/ create receipt
  createReceipt: (receiptData: any) => request<any>(`/api/receipts`, { method: "POST", body: JSON.stringify(receiptData) }),/// update receipt status
  updateReceiptStatus: (receiptId: string, status: string) => request<any>(`/api/receipts/${receiptId}/status`, { method: "PUT", body: JSON.stringify({ status }) }),/\/ delete receipt
  deleteReceipt: (receiptId: string) => request<any>(`/api/receipts/${receiptId}`, { method: "DELETE" }),/// get receipt voucher
  getReceiptVoucher: (receiptId: string) => request<any>(`/api/receipts/${receiptId}/voucher`),
/\/ delete receipt
/\/ get receipt voucher
    request<any>(`/purchaseorders/${poId}/receipts/${receiptId}`, { method: 'PUT', body: JSON.stringify({ amount, method, reference, notes }) }),

  // ---- Mailboxes / Email-to-ticket ----
  getMailboxRule: (mailboxId: string) => request<{ data: any }>(`/mailboxes/${mailboxId}/rule`),
  saveMailboxRule: (mailboxId: string, data: any) =>
    request<any>(`/mailboxes/${mailboxId}/rule`, { method: 'PUT', body: JSON.stringify(data) }),
  syncMailbox: (mailboxId: string) =>
    request<any>(`/mailboxes/${mailboxId}/sync`, { method: 'POST', body: JSON.stringify({}) }),

  // ---- RSS ----
  getRssEntries: (feedId: string) => request<{ data: any[]; unread: number }>(`/rssfeeds/${feedId}/entries`),
  fetchRssFeed: (feedId: string) =>
    request<any>(`/rssfeeds/${feedId}/fetch`, { method: 'POST', body: JSON.stringify({}) }),
  markRssRead: (entryId: string, isRead?: boolean) =>
    request<any>(`/rssentries/${entryId}/read`, { method: 'POST', body: JSON.stringify({ isRead: isRead !== false }) }),

  // ---- Google sync ----
  getGoogleAccounts: () => request<{ data: any[] }>('/google/accounts'),
  getGoogleAuthUrl: () => request<{ data: any }>('/google/auth-url'),
  connectGoogle: (data: any) => request<any>('/google/token', { method: 'POST', body: JSON.stringify(data) }),
  syncGoogle: (accountId: string, mode?: string) =>
    request<any>('/google/sync', { method: 'POST', body: JSON.stringify({ accountId, mode }) }),
  disconnectGoogle: (id: string) => request<any>(`/google/accounts/${id}`, { method: 'DELETE' }),

  // ---- Layout editor ----
  getModuleLayout: (moduleName: string) => request<{ data: any[] }>(`/layout/${moduleName}`),
  saveModuleLayout: (moduleName: string, tabName: string, data: any) =>
    request<any>(`/layout/${moduleName}/${encodeURIComponent(tabName)}`, { method: 'PUT', body: JSON.stringify(data) }),

  // ---- Picklist dependencies ----
  getPicklistDependencies: (moduleName?: string) => {
    const qs = moduleName ? `?moduleName=${encodeURIComponent(moduleName)}` : ''
    return request<{ data: any[] }>(`/picklist-dependencies${qs}`)
  },
  createPicklistDependency: (data: any) =>
    request<any>('/picklist-dependencies', { method: 'POST', body: JSON.stringify(data) }),
  deletePicklistDependency: (id: string) =>
    request<any>(`/picklist-dependencies/${id}`, { method: 'DELETE' }),
  resolvePicklistDependency: (data: any) =>
    request<{ data: any[] }>('/picklist-dependencies/resolve', { method: 'POST', body: JSON.stringify(data) }),

  // ---- Email templates ----
  previewEmailTemplate: (id: string, variables?: any) =>
    request<any>(`/emailtemplates/${id}/preview`, { method: 'POST', body: JSON.stringify({ variables: variables || {} }) }),
  sendEmailTemplate: (id: string, data: any) =>
    request<any>(`/emailtemplates/${id}/send`, { method: 'POST', body: JSON.stringify(data) }),

  // ---- Product price ----
  computeProductPrice: (id: string, data: any) =>
    request<any>(`/products/${id}/compute-price`, { method: 'POST', body: JSON.stringify(data) }),

  // ---- Call logs / PBX ----
  clickToCall: (data: any) =>
    request<any>('/calllogs/click-to-call', { method: 'POST', body: JSON.stringify(data) }),
  getPbxConfig: () => request<{ data: any }>('/pbx/config'),
  updatePbxConfig: (data: any) =>
    request<{ data: any }>('/pbx/config', { method: 'PUT', body: JSON.stringify(data) }),
  testPbxConnection: () => request<{ ok: boolean; message: string }>('/pbx/test', { method: 'POST' }),
  dialNumber: (data: any) =>
    request<any>('/pbx/dial', { method: 'POST', body: JSON.stringify(data) }),

  // ---- REST WebService API ----
  restLogin: (username: string, password: string) =>
    request<any>('/rest/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  restDescribe: (module: string, sessionName: string) =>
    request<any>(`/rest/describe?module=${encodeURIComponent(module)}&sessionName=${encodeURIComponent(sessionName)}`),

  // ---- API keys ----
  getApiKeys: () => request<{ data: any[] }>('/apikeys'),
  createApiKey: (data: any) => request<any>('/apikeys', { method: 'POST', body: JSON.stringify(data) }),
  deleteApiKey: (id: string) => request<any>(`/apikeys/${id}`, { method: 'DELETE' }),

  // ---- Presence ----
  heartbeat: () => request<{ ok: boolean }>('/presence/heartbeat', { method: 'POST' }),
  getPresenceUsers: () => request<{ data: any[] }>('/presence'),

  // Dedicated SaaS support (separate from organization chat)
  supportList: () => request<any>('/support/conversations'),
  supportCreate: (data: { subject?: string; message?: string; channel?: 'SUPPORT' | 'FEEDBACK' | 'REQUIREMENT' }) => request<any>('/support/conversations', { method: 'POST', body: JSON.stringify(data) }),
  supportGet: (id: string) => request<any>(`/support/conversations/${id}`),
  supportMessages: (id: string) => request<any>(`/support/conversations/${id}/messages`),
  supportSend: (id: string, content: string, clientMessageId: string, attachment?: any) => request<any>(`/support/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ content, clientMessageId, attachment }) }),
  supportRequestAgent: (id: string, priority = 'NORMAL') => request<any>(`/support/conversations/${id}/request-agent`, { method: 'POST', body: JSON.stringify({ priority }) }),
  supportRead: (id: string) => request<any>(`/support/conversations/${id}/read`, { method: 'POST' }),
  supportReopen: (id: string) => request<any>(`/support/conversations/${id}/reopen`, { method: 'POST' }),
  supportClose: (id: string) => request<any>(`/support/conversations/${id}/close`, { method: 'POST' }),
  adminSupportList: (params?: Record<string, string>) => request<any>(`/admin/support/conversations${params ? `?${new URLSearchParams(params)}` : ''}`),
  adminSupportGet: (id: string) => request<any>(`/admin/support/conversations/${id}`),
  adminSupportMessages: (id: string) => request<any>(`/admin/support/conversations/${id}/messages`),
  adminSupportClaim: (id: string) => request<any>(`/admin/support/conversations/${id}/claim`, { method: 'POST' }),
  adminSupportAccept: (id: string) => request<any>(`/admin/support/conversations/${id}/accept`, { method: 'POST' }),
  adminSupportSend: (id: string, content: string, clientMessageId: string, attachment?: any) => request<any>(`/admin/support/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ content, clientMessageId, attachment }) }),
  adminSupportResolve: (id: string) => request<any>(`/admin/support/conversations/${id}/resolve`, { method: 'POST' }),
  adminSupportPriority: (id: string, priority: string) => request<any>(`/admin/support/conversations/${id}/priority`, { method: 'POST', body: JSON.stringify({ priority }) }),
  adminSupportTransfer: (id: string, agentId: string, reason = '') => request<any>(`/admin/support/conversations/${id}/transfer`, { method: 'POST', body: JSON.stringify({ agentId, reason }) }),
  adminSupportReopen: (id: string) => request<any>(`/admin/support/conversations/${id}/reopen`, { method: 'POST' }),
  adminSupportAgents: () => request<any>('/admin/support/agents'),
  adminSupportStats: () => request<any>('/admin/support/stats'),

  // ---- Portal ----
  registerPortal: (contactId: string, accessCode?: string) =>
    request<any>('/portal/register', { method: 'POST', body: JSON.stringify({ contactId, accessCode }) }),
  unregisterPortal: (contactId: string) =>
    request<any>('/portal/unregister', { method: 'POST', body: JSON.stringify({ contactId }) }),
  portalUsers: () => request<{ data: any[] }>('/portal/users'),

  // ---- AI ----
  getAiPrompts: () => request<{ data: any[] }>('/ai/prompts'),
  saveAiPrompt: (data: any) => request<any>('/ai/prompts', { method: 'POST', body: JSON.stringify(data) }),
  getAiLogs: () => request<{ data: any[] }>('/ai/logs'),
  aiChat: (message: string) => request<{ data: any }>('/ai/chat', { method: 'POST', body: JSON.stringify({ message }) }),
  aiGenerate: (data: any) => request<{ data: any }>('/ai/generate', { method: 'POST', body: JSON.stringify(data) }),
  aiSuggest: (module: string, fieldName: string) => request<{ data: any }>('/ai/suggest', { method: 'POST', body: JSON.stringify({ module, fieldName }) }),
  aiDraftEmail: (data: any) => request<{ data: any }>('/ai/draft-email', { method: 'POST', body: JSON.stringify(data) }),
  aiMeetingSummary: (data: any) => request<{ data: any }>('/ai/meeting-summary', { method: 'POST', body: JSON.stringify(data) }),
  aiCustomerSummary: (recordId: string) => request<{ data: any }>('/ai/customer-summary', { method: 'POST', body: JSON.stringify({ recordId }) }),
  aiLeadScore: (leadId: string) => request<{ data: any }>('/ai/lead-score', { method: 'POST', body: JSON.stringify({ leadId }) }),
  aiLeadScoreBatch: (data?: any) => request<{ data: any[] }>('/ai/lead-score/batch', { method: 'POST', body: JSON.stringify(data || {}) }),
  aiOppPrediction: (potentialId: string) => request<{ data: any }>('/ai/opportunity-prediction', { method: 'POST', body: JSON.stringify({ potentialId }) }),
  aiSuggestActions: (recordId: string) => request<{ data: any }>('/ai/suggest-actions', { method: 'POST', body: JSON.stringify({ recordId }) }),
  aiGenerateEmail: (data: any) => request<{ data: any }>('/ai/generate-email', { method: 'POST', body: JSON.stringify(data) }),
  aiInsights: () => request<{ data: any }>('/ai/insights'),
}
