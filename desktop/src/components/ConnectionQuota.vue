<script setup lang="ts">
import { ref } from 'vue';
import { requestApi } from '@/services/api';
const props = defineProps<{ connectionId: string }>();
type Account = {
  account: string | null;
  plan: string | null;
  authenticated?: boolean | null;
  authMethod?: string | null;
  source: string;
  detail?: string;
  quotaError?: string | null;
  windows: { name: string; usedPercent: number; resetsAt: number | null }[];
};
const expanded = ref(false),
  loading = ref(false),
  data = ref<Account | null>(null),
  error = ref('');
async function read() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await requestApi<Account>(
      '/api/connections/' + encodeURIComponent(props.connectionId) + '/status',
    );
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取用量失败';
  } finally {
    loading.value = false;
  }
}
function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value && !data.value && !loading.value) void read();
}
</script>
<template>
  <div class="quota">
    <button
      type="button"
      class="btn btn-ghost interactive quota-trigger"
      :aria-expanded="expanded"
      @click="toggle"
    >
      状态与用量
    </button>
    <div v-if="expanded" class="quota-body" :aria-busy="loading">
      <span v-if="loading">正在读取…</span>
      <template v-if="data">
        <strong v-if="data.authenticated === false" role="alert">未登录</strong>
        <strong v-else-if="data.plan || data.account">{{
          [data.plan, data.account, data.authMethod].filter(Boolean).join(' · ')
        }}</strong>
        <div v-for="w in data.windows" :key="w.name" class="window">
          <div>
            {{ w.name }} <b>{{ Math.round(w.usedPercent * 100) / 100 }}% 已用</b>
          </div>
          <progress :aria-label="w.name" :value="w.usedPercent" max="100"></progress>
          <small v-if="w.resetsAt">{{ new Date(w.resetsAt).toLocaleString() }} 重置</small>
        </div>
        <span v-if="!data.windows.length && !data.quotaError">{{ data.detail || '来源未提供额度' }}</span>
        <span v-if="data.quotaError">{{ data.quotaError }}</span>
      </template>
      <span v-if="error" role="alert">{{ error }}</span>
      <button v-if="!loading" class="quota-refresh" type="button" @click="read">刷新</button>
    </div>
  </div>
</template>
<style scoped>
.quota {
  display: contents;
}
.quota-trigger {
  height: 28px;
  padding: 0 9px;
  font-size: 12px;
  order: 2;
  flex-shrink: 0;
}
.quota-body {
  width: 100%;
  min-width: 0;
  flex-basis: 100%;
  order: 5;
  border-top: 1px solid var(--line);
  padding: 10px 0 0;
  font-size: 12px;
  color: var(--muted);
}
.quota-body strong {
  display: block;
  font-weight: 500;
  color: var(--ink);
}
.window {
  margin: 10px 0;
}
.window div {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.window b {
  font-weight: 500;
  color: var(--ink);
}
.window progress {
  width: 100%;
  height: 4px;
  accent-color: var(--ink);
}
.quota-refresh {
  border: 0;
  padding: 4px 7px;
  font: inherit;
  color: var(--ink);
  background: transparent;
  cursor: pointer;
}
</style>
