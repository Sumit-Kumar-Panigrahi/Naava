import { createAuthHandlers } from '../_lib/auth.js';

const { resendOtp } = createAuthHandlers();

export default resendOtp;
