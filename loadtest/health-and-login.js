import http from 'k6/http';
import { check, sleep } from 'k6';

let BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8000';
while (BASE_URL.endsWith('/')) {
  BASE_URL = BASE_URL.slice(0, -1);
}
const EMAIL = __ENV.LOADTEST_EMAIL || 'loadtest@finsight.dev';
const PASSWORD = __ENV.LOADTEST_PASSWORD || 'LoadTestPass!2026';

if (BASE_URL.includes('onrender.com') || BASE_URL.includes('vercel.app') || BASE_URL.includes('hf.space')) {
  throw new Error(
    `Refusing to load-test a live host (${BASE_URL}). Point BASE_URL at a local instance only.`
  );
}

http.setResponseCallback(http.expectedStatuses(200, 429));

export const options = {
  vus: 2,
  duration: '20s',
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<1500'],
  },
};

export function setup() {
  const register = http.post(
    `${BASE_URL}/api/auth/register`,
    JSON.stringify({
      email: EMAIL,
      password: PASSWORD,
      fullName: 'Load Test',
      role: 'Cloud FinOps Engineer',
    }),
    { headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' } }
  );
  if (register.status !== 200 && register.status !== 429) {
    throw new Error(`register failed: ${register.status} ${register.body}`);
  }
}

function healthIsOk(res) {
  return res.status === 200;
}

function loginIsOkOrLimited(res) {
  return res.status === 200 || res.status === 429;
}

export default function loadHealthAndLogin() {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { 'health is 200': healthIsOk });

  const login = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' } }
  );
  check(login, {
    'login is 200 or 429': loginIsOkOrLimited,
  });
  sleep(1);
}
