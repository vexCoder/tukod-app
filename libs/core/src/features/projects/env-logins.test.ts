import {describe, expect, it} from 'vite-plus/test';
import {connectsElsewhere, loginsIn, withPicks} from './env-logins';

describe('connectsElsewhere', () => {
  it.each([
    ['DATABASE_URL', 'postgres://ann:pa@ss@db.example.com:5432/app'],
    [
      'MONGO_URI',
      'mongodb+srv://ann:pw@cluster0.example.net/?retryWrites=true',
    ],
    ['MONGO_URI', 'mongodb://localhost:27017,two.example.com:27017/app'],
    ['JDBC_URL', 'jdbc:postgresql://10.0.0.4/app'],
    ['SQL', 'Server=tcp:sql.example.com,1433;Database=app;User Id=ann'],
    ['PG', 'host=db.example.com user=ann'],
    ['DB_HOST', 'db.example.com'],
    ['REDIS_HOST', 'cache'],
    ['DB_HOST', '10.0.0.4:5432'],
    ['KAFKA', 'broker.example.com:9092'],
    ['API_URL', 'https://api.example.com/v1'],
    ['DATABASE_URL', 'postgres://ann@[2001:db8::1]:5432/app'],
    ['DATABASE_URL', 'postgres://ann@${DB_HOST}/app'],
  ])('is so of %s=%s', (name, value) => {
    expect(connectsElsewhere(name, value)).toBe(true);
  });

  it.each([
    ['DATABASE_URL', 'postgres://ann:pw@localhost:5432/app'],
    ['DATABASE_URL', 'postgres://ann:pw@127.0.0.1/app'],
    ['DATABASE_URL', 'postgres://ann@[::1]:5432/app'],
    ['DATABASE_URL', 'postgresql:///app'],
    ['DATABASE_URL', 'file:./dev.db'],
    ['DATABASE_URL', 'file:///c:/data/dev.db'],
    ['SITE', 'http://app.localhost:3000'],
    ['REDIS_URL', 'redis://host.docker.internal:6379'],
    ['SQL', 'Server=localhost,1433;Database=app'],
    ['HOST', '0.0.0.0'],
    ['DB_HOST', 'localhost'],
    ['PORT', '3000'],
    ['VERSION', '1.2.3'],
    ['MAIL_FROM', 'ann@example.com'],
    ['SECRET', 'c2VjcmV0'],
    ['EMPTY', ''],
  ])('isn’t of %s=%s', (name, value) => {
    expect(connectsElsewhere(name, value)).toBe(false);
  });
});

describe('loginsIn', () => {
  it('has each name once, whatever its line looks like, and none commented out', () => {
    expect(
      loginsIn(
        [
          'PORT=3000',
          'export DATABASE_URL="postgres://ann@db.example.com/app" # live',
          "  MONGO_URI = 'mongodb://m.example.com/app'",
          'DATABASE_URL=postgres://ann@db2.example.com/app',
          '# REDIS_URL=redis://r.example.com',
          'LOCAL_URL=postgres://localhost/app # was db.example.com',
        ].join('\r\n'),
      ),
    ).toEqual(['DATABASE_URL', 'MONGO_URI']);
  });

  it('reads what a value takes from another', () => {
    expect(
      loginsIn(
        [
          'DB_HOST=db.example.com',
          'HERE=localhost',
          'DATABASE_URL=postgres://ann@${DB_HOST}/app',
          'TEST_URL=postgres://ann@$HERE/app',
          'OTHER_URL=postgres://ann@${NOWHERE:-localhost}/app',
          'LOOP_URL=postgres://${LOOP_URL}',
        ].join('\n'),
      ),
    ).toEqual(['DB_HOST', 'DATABASE_URL', 'LOOP_URL']);
  });
});

describe('withPicks', () => {
  const file = [
    '# The app',
    'PORT=3000',
    'export DATABASE_URL="postgres://ann:pw@db.example.com/app"',
    'MONGO_URI=mongodb://ann:pw@m.example.com/app',
    '#REDIS_URL=redis://:pw@r.example.com',
    'KEY="one',
    'two"',
    '',
  ].join('\r\n');

  it('leaves out what connects elsewhere until it is picked, keeping every other byte', () => {
    expect(withPicks(file, [])).toBe(
      [
        '# The app',
        'PORT=3000',
        '# DATABASE_URL is left out by tukod: it connects to another computer',
        '# MONGO_URI is left out by tukod: it connects to another computer',
        '# REDIS_URL is left out by tukod: it connects to another computer',
        'KEY="one',
        'two"',
        '',
      ].join('\r\n'),
    );
  });

  it('puts the one on this computer in its place, and keeps one that is allowed', () => {
    const [, , database, mongo] = withPicks(file, [
      {
        name: 'DATABASE_URL',
        choice: 'local',
        local: 'postgres://localhost/a b',
      },
      {name: 'MONGO_URI', choice: 'allow', local: null},
    ]).split('\r\n');

    expect(database).toBe("export DATABASE_URL='postgres://localhost/a b'");
    expect(mongo).toBe('MONGO_URI=mongodb://ann:pw@m.example.com/app');
  });

  it('leaves out one to be on this computer that isn’t said yet', () => {
    expect(
      withPicks('A_URL=https://a.example.com', [
        {name: 'A_URL', choice: 'local', local: null},
      ]),
    ).toBe('# A_URL is left out by tukod: it connects to another computer');
  });
});
