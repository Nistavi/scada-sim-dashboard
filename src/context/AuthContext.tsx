import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User, ConnectedUser } from '../types';

interface AuthContextType {
  currentUser: User | null;
  isAuthenticated: boolean;
  connectedUsers: ConnectedUser[];
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  mockUsers: User[];
}

const hashPassword = async (text: string): Promise<string> => {
  const msgUint8 = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
};

// Predefined mock users with individual password hashes
export const MOCK_USERS: (User & { passwordHash: string })[] = [
  {
    id: 'usr-1',
    username: 'admin',
    passwordHash: '5fc91534e2a9db540dc480b5384d318abceb697b5eda451237fbe0ef4bc38a22',
    name: 'Yunis Ramirez',
    role: 'admin',
    roleLabel: 'Administrador del Sistema',
    avatarColor: 'from-purple-500 to-indigo-600',
  },
  {
    id: 'usr-2',
    username: 'operador1',
    passwordHash: 'e461636e1b8f193302114d27db128bc5c4c8f78680b913d1440130d715e8724b',
    name: 'Luis Tapia',
    role: 'operador1',
    roleLabel: 'Operador Turno Mañana',
    avatarColor: 'from-cyan-500 to-blue-600',
  },
  {
    id: 'usr-3',
    username: 'operador2',
    passwordHash: '629b3bc7e8091cc048719f8d4b2ec39ebd6d70c23e53aa344627c9519938e4e8',
    name: 'Matías Aguilera',
    role: 'operador2',
    roleLabel: 'Operador Turno Tarde',
    avatarColor: 'from-emerald-500 to-teal-600',
  },
  {
    id: 'usr-4',
    username: 'supervisor',
    passwordHash: '23fe3fb57fe57c347e5f1a489b0d3f453c609aea717fae266486b595d7d93e67',
    name: 'Sebastian Torres',
    role: 'supervisor',
    roleLabel: 'Supervisor de Planta',
    avatarColor: 'from-amber-500 to-orange-600',
  }
];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const STORAGE_KEY = 'scada_auth_user';
const SESSIONS_KEY = 'scada_active_sessions_v1';

type SessionsMap = Record<string, ConnectedUser>;

const readActiveSessions = (): SessionsMap => {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const writeActiveSessions = (map: SessionsMap) => {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(map));
  } catch (err) {
    console.error('Error writing active sessions:', err);
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const savedUser = localStorage.getItem(STORAGE_KEY);
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  });

  const [connectedUsers, setConnectedUsers] = useState<ConnectedUser[]>([]);

  // Keep localStorage sync with currentUser
  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [currentUser]);

  // Real-time Session Heartbeat & Cross-tab Sync
  useEffect(() => {
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('scada_presence_channel') : null;

    const refreshSessions = () => {
      const now = Date.now();
      const currentMap = readActiveSessions();
      const updatedMap: SessionsMap = {};

      // Retain unexpired sessions (active within last 8 seconds)
      Object.values(currentMap).forEach((user) => {
        if (now - user.lastActive < 8000) {
          updatedMap[user.username] = user;
        }
      });

      // Heartbeat for current user if logged in
      if (currentUser) {
        const existing = updatedMap[currentUser.username];
        updatedMap[currentUser.username] = {
          ...currentUser,
          connectedAt: existing ? existing.connectedAt : new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
          lastActive: now,
        };
      }

      writeActiveSessions(updatedMap);
      setConnectedUsers(Object.values(updatedMap));
    };

    // Initial sync
    refreshSessions();

    // Heartbeat every 2.5s
    const heartbeatInterval = setInterval(() => {
      refreshSessions();
    }, 2500);

    // Storage event listener (sync across different windows/tabs)
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === SESSIONS_KEY) {
        const currentMap = readActiveSessions();
        setConnectedUsers(Object.values(currentMap));
      }
    };

    window.addEventListener('storage', handleStorageChange);

    if (channel) {
      channel.onmessage = () => {
        const currentMap = readActiveSessions();
        setConnectedUsers(Object.values(currentMap));
      };
    }

    // Cleanup on window unload
    const handleUnload = () => {
      if (currentUser) {
        const currentMap = readActiveSessions();
        delete currentMap[currentUser.username];
        writeActiveSessions(currentMap);
        if (channel) channel.postMessage('USER_DISCONNECTED');
      }
    };

    window.addEventListener('beforeunload', handleUnload);

    return () => {
      clearInterval(heartbeatInterval);
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('beforeunload', handleUnload);
      if (channel) channel.close();
    };
  }, [currentUser]);

  const login = async (username: string, password: string) => {
    const userMatch = MOCK_USERS.find(
      (u) => u.username.toLowerCase() === username.trim().toLowerCase()
    );

    if (!userMatch) {
      return { success: false, error: 'Usuario no encontrado.' };
    }

    const inputHash = await hashPassword(password);
    if (inputHash !== userMatch.passwordHash) {
      return { success: false, error: 'Contraseña incorrecta.' };
    }

    // Strip passwordHash from state
    const { passwordHash: _, ...userWithoutPass } = userMatch;
    setCurrentUser(userWithoutPass);
    return { success: true };
  };

  const logout = () => {
    if (currentUser) {
      const currentMap = readActiveSessions();
      delete currentMap[currentUser.username];
      writeActiveSessions(currentMap);
    }
    setCurrentUser(null);
  };

  const publicMockUsers = MOCK_USERS.map(({ passwordHash: _, ...u }) => u);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        isAuthenticated: !!currentUser,
        connectedUsers,
        login,
        logout,
        mockUsers: publicMockUsers,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser usado dentro de un AuthProvider');
  }
  return context;
};
