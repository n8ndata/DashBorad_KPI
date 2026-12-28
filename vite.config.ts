import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ command }) => ({
  // GitHub Pages โฮสต์ที่ /DashBorad_KPI/ ส่วน local dev ใช้ root /
  base: command === 'build' ? '/DashBorad_KPI/' : '/',
  plugins: [react()],
}))
