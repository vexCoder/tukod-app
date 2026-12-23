/** What is to go in a login's place isn't on this computer, or isn't said. */
export class EnvLoginNotLocalError extends Error {
  override readonly name = 'EnvLoginNotLocalError';

  constructor(readonly login: string) {
    super(
      `Say what ${login} is on this computer, like postgres://localhost:5432/app.`,
    );
  }
}
