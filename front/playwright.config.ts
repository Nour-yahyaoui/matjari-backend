import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./e2e', fullyParallel:false, workers:1, retries:0,
 timeout:60000, expect:{timeout:10000},
 reporter:process.env.CI?[['github'],['list'],['html',{open:'never'}]]:[['list'],['html',{open:'never'}]],
 use:{baseURL:'http://127.0.0.1:3100',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],
 webServer:[
  {command:'cargo run --locked --manifest-path ../actix/Cargo.toml',url:'http://127.0.0.1:8081/api/health',timeout:240000,reuseExistingServer:false,
   env:{PORT:'8081',DATABASE_PATH:process.env.E2E_DATABASE_PATH||`/tmp/matjari-e2e-${process.pid}.sqlite`,SESSION_KEY:'e2e-test-secret-only-not-for-production-123456',ALLOW_REGISTRATION:'true'}},
  {command:'npm run start -- --port 3100',url:'http://127.0.0.1:3100',timeout:60000,reuseExistingServer:false,
   env:{ACTIX_API_URL:'http://127.0.0.1:8081',APP_ORIGIN:'http://127.0.0.1:3100'}},
 ],
});
