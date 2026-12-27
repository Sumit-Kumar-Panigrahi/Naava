import { createAuthHandlers } from '../_lib/auth.js';

const { verifyOtp } = createAuthHandlers();

export default verifyOtp;
