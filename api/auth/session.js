import { createAuthHandlers } from '../_lib/auth.js';

const { session } = createAuthHandlers();

export default session;
