/**
 * Password of the super admin that the older suites sign in with. It is never written in the code.
 * That account must already exist in the test database.
 */
export function testAdminPassword(): string {
  const password = process.env.TEST_ADMIN_PASSWORD;
  if (!password) {
    throw new Error('Set TEST_ADMIN_PASSWORD to the password of the super admin in your test database.');
  }
  return password;
}
