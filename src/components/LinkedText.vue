<script setup lang="ts">
import { computed } from 'vue';
import { linkifyText } from '../lib/linkify';

const props = defineProps<{ text: string }>();
const segments = computed(() => linkifyText(props.text));
</script>

<template>
  <template v-for="(segment, index) in segments" :key="index">
    <a
      v-if="segment.type === 'link'"
      class="linked-text__link"
      :href="segment.href"
      target="_blank"
      rel="noopener noreferrer"
    >{{ segment.text }}</a>
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<style scoped>
.linked-text__link {
  color: var(--accent-text);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.linked-text__link:hover {
  text-decoration-thickness: 2px;
}
</style>
