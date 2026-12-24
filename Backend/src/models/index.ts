export interface AuthUser {
  name: string;
  role: string;
}

export interface SessionContext {
  token: string;
  actor: string;
  user: AuthUser;
}

export interface AdminPolicy {
  permission: string;
  sql: string;
}

export interface DbErrorLike {
  code?: string;
  detail?: string;
  message?: string;
}

export interface ComboProductInput {
  id: number;
  quantity: number;
}
