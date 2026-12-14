import { defineStore } from 'pinia';
import axios from 'axios';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as null | { id: number; name: string; email: string; roles: string[] },
    token: null as string | null,
  }),
  actions: {
    async login(email: string, password: string) {
      const { data } = await axios.post('/api/v1/auth/login', { email, password });
      this.token = data.data.token;
      this.user = data.data.user;
      axios.defaults.headers.common.Authorization = `Bearer ${this.token}`;
    },
    async logout() {
      await axios.post('/api/v1/auth/logout');
      this.token = null;
      this.user = null;
      delete axios.defaults.headers.common.Authorization;
    },
  },
});
