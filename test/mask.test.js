import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mask, isValidCpf, isValidCnpj, passesLuhn, LABELS } from '../extension/lib/mask.js';

// Segredos falsos montados em tempo de execução, para não parecerem chaves
// reais para scanners de repositório.
const fake = (prefix, n, ch = 'a1B2') => prefix + ch.repeat(Math.ceil(n / ch.length)).slice(0, n);

const masks = (input, label) => {
  const out = mask(input);
  assert.ok(out.includes(label), `esperava ${label} em: ${out}`);
  return out;
};

test('entradas vazias ou inválidas', () => {
  assert.equal(mask(''), '');
  assert.equal(mask(undefined), '');
  assert.equal(mask(null), '');
  assert.equal(mask(42), '');
});

test('texto comum não é alterado', () => {
  const samples = [
    'como fazer pão de queijo',
    'qual a diferença entre let e const em JavaScript',
    'melhores filmes de 2024',
    'explique o que é um token em NLP',
    'como trocar a senha do wifi',
    'token: o que é?',
    'receita com 3 ovos e 200g de farinha',
    'iphone 15 pro max preço',
    'tabela fipe 2023'
  ];
  for (const s of samples) assert.equal(mask(s), s);
});

test('chaves privadas PEM', () => {
  const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE KEY-----';
  const out = masks(`minha chave ${pem} fim`, LABELS.privateKey);
  assert.ok(!out.includes('MIIEow'));
  assert.ok(out.endsWith('fim'));
  // bloco sem o final também é mascarado até o fim do texto
  const cut = masks('-----BEGIN PRIVATE KEY-----\nMIIEvQ', LABELS.privateKey);
  assert.ok(!cut.includes('MIIEvQ'));
});

test('JWT', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  const out = masks(`o token é ${jwt}`, LABELS.token);
  assert.ok(!out.includes('eyJ'));
});

test('chaves de API conhecidas', () => {
  const keys = [
    fake('sk-ant-api03-', 60),
    fake('sk-proj-', 48),
    fake('sk-', 48),
    fake('sk_live_', 24),
    fake('ghp_', 36),
    fake('github_pat_', 40),
    fake('glpat-', 20),
    'AKIA' + 'ABCDEFGHIJ123456',
    fake('AIza', 35),
    fake('xoxb-', 30, '12-ab'),
    fake('hf_', 34),
    fake('npm_', 36)
  ];
  for (const key of keys) {
    const out = masks(`usa a chave ${key} aqui`, LABELS.apiKey);
    assert.ok(!out.includes(key), `vazou: ${key}`);
  }
});

test('cabeçalhos Authorization', () => {
  const out = masks('Authorization: Bearer abc.def-123456789', LABELS.token);
  assert.ok(out.includes('Bearer [TOKEN]'));
  assert.ok(!out.includes('abc.def'));
  const basic = masks('Basic dXNlcjpwYXNzd29yZA==', LABELS.token);
  assert.ok(!basic.includes('dXNlcjpw'));
});

test('credenciais em URL', () => {
  const out = masks('conecta em postgres://admin:s3nh4F0rte@db.local:5432/app', LABELS.credentials);
  assert.ok(!out.includes('s3nh4F0rte'));
  assert.ok(!out.includes('admin'));
  assert.ok(out.includes('db.local'));
});

test('senhas em pares chave=valor e frases', () => {
  const cases = [
    'senha: hunter2',
    'Senha = minhasenha',
    'password=abc',
    'PASSWORD: "x y"',
    'minha senha é cachorro123',
    'my password is qwerty',
    'pwd=1234',
    "passwd='segredo'"
  ];
  for (const c of cases) {
    const out = masks(c, LABELS.password);
    for (const secret of ['hunter2', 'minhasenha', 'cachorro123', 'qwerty', '1234', 'segredo']) {
      assert.ok(!out.includes(secret), `vazou ${secret} em: ${out}`);
    }
  }
  assert.equal(mask('password=abc&user=joao'), 'password=[SENHA]&user=joao');
});

test('tokens em pares chave=valor e parâmetros de URL', () => {
  assert.equal(
    mask('https://api.exemplo.com/v1?access_token=abc123def456&page=2'),
    'https://api.exemplo.com/v1?access_token=[TOKEN]&page=2'
  );
  const out = masks('api_key: 9f8e7d6c5b4a', LABELS.token);
  assert.ok(!out.includes('9f8e7d6c5b4a'));
  assert.ok(mask('client_secret = s3cr3tvalue').includes('[TOKEN]'));
  // nomes genéricos sem valor com cara de segredo ficam como estão
  assert.equal(mask('auth: como funciona'), 'auth: como funciona');
  assert.equal(mask('chave: qual usar'), 'chave: qual usar');
});

test('não remascara um rótulo já aplicado', () => {
  const out = mask(`api_key=${fake('sk-ant-api03-', 50)}`);
  assert.equal(out, 'api_key=[CHAVE_API]');
});

test('e-mails', () => {
  assert.equal(mask('manda para fulano.silva+tag@empresa.com.br hoje'), 'manda para [EMAIL] hoje');
  assert.equal(mask('a@b.io'), '[EMAIL]');
  assert.equal(mask('use @decorators em python'), 'use @decorators em python');
});

test('validador de CPF', () => {
  assert.ok(isValidCpf('529.982.247-25'));
  assert.ok(isValidCpf('52998224725'));
  assert.ok(!isValidCpf('52998224726'));
  assert.ok(!isValidCpf('11111111111'));
  assert.ok(!isValidCpf('123'));
});

test('CPF formatado é sempre mascarado; só dígitos, apenas se válido', () => {
  assert.equal(mask('meu cpf é 529.982.247-25'), 'meu cpf é [CPF]');
  assert.equal(mask('cpf 123.456.789-00 inválido'), 'cpf [CPF] inválido');
  assert.equal(mask('cpf 529982247-25'), 'cpf [CPF]');
  assert.equal(mask('cpf 52998224725'), 'cpf [CPF]');
  assert.equal(mask('pedido 52998224726'), 'pedido 52998224726');
});

test('validador de CNPJ numérico e alfanumérico', () => {
  assert.ok(isValidCnpj('11.222.333/0001-81'));
  assert.ok(isValidCnpj('11222333000181'));
  assert.ok(!isValidCnpj('11222333000182'));
  assert.ok(!isValidCnpj('00000000000000'));
  assert.ok(isValidCnpj('12.ABC.345/01DE-35'));
  assert.ok(isValidCnpj('12abc34501de35'));
  assert.ok(!isValidCnpj('12ABC34501DE36'));
});

test('CNPJ', () => {
  assert.equal(mask('empresa 11.222.333/0001-81 ltda'), 'empresa [CNPJ] ltda');
  assert.equal(mask('cnpj 11222333000181'), 'cnpj [CNPJ]');
  assert.equal(mask('cnpj novo 12.ABC.345/01DE-35'), 'cnpj novo [CNPJ]');
  assert.equal(mask('cnpj novo 12ABC34501DE35'), 'cnpj novo [CNPJ]');
});

test('validador de Luhn', () => {
  assert.ok(passesLuhn('4111111111111111'));
  assert.ok(passesLuhn('5500 0000 0000 0004'));
  assert.ok(!passesLuhn('4111111111111112'));
  assert.ok(!passesLuhn('0000000000000000'));
});

test('cartões', () => {
  assert.equal(mask('cartão 4111 1111 1111 1111 val 12/30'), 'cartão [CARTAO] val 12/30');
  assert.equal(mask('4111-1111-1111-1111'), '[CARTAO]');
  assert.equal(mask('5500000000000004'), '[CARTAO]');
  assert.equal(mask('378282246310005'), '[CARTAO]'); // Amex, 15 dígitos
  // número longo que não passa no Luhn fica como está
  assert.equal(mask('protocolo 4111111111111112'), 'protocolo 4111111111111112');
});

test('tokens genéricos longos', () => {
  const tok = 'a8f5f167f44f4964e6c998dee827110c'; // 32 chars, letras e números
  assert.equal(mask(`hash ${tok}`), 'hash [TOKEN]');
  // palavra longa só de letras não é token
  const word = 'pneumoultramicroscopicossilicovulcanoconiotico';
  assert.equal(mask(word), word);
});

test('vários dados no mesmo texto', () => {
  const input =
    'Oi, sou joao@x.com, cpf 529.982.247-25, cartão 4111111111111111, senha: abc123 e a chave ' +
    fake('sk-ant-api03-', 50);
  const out = mask(input);
  assert.equal(
    out,
    'Oi, sou [EMAIL], cpf [CPF], cartão [CARTAO], senha: [SENHA] e a chave [CHAVE_API]'
  );
});
