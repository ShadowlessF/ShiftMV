import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'tests/browser',workers:1,retries:0,timeout:30000,
 use:{baseURL:'http://127.0.0.1:4173',browserName:'chromium',trace:'retain-on-failure'},
 webServer:{command:'python3 -m http.server 4173 --bind 127.0.0.1',url:'http://127.0.0.1:4173',reuseExistingServer:!process.env.CI},
 reporter:[['list'],['html',{open:'never'}]]
});
