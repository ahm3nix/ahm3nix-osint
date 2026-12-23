<script setup>
import { computed } from 'vue';
import { flagEmoji } from '../../../data/aircraftCountry.js';
import { ownerFlagStyle } from '../../ownerFlag.js';

/** A country's flag beside its name: from the flag sheet, else its emoji. */
const props = defineProps({ code: { type: String, required: true } });
const style = computed(() =>
  ownerFlagStyle(props.code, { widthPx: 16, heightPx: 12 }),
);
</script>

<template>
  <i class="c-flag" aria-hidden="true" :style="style">{{
    style ? '' : flagEmoji(code)
  }}</i>
</template>
