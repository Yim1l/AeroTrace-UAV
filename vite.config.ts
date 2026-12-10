import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({base:"/AeroTrace-UAV/",plugins:[vue()],worker:{format:'es'}})

