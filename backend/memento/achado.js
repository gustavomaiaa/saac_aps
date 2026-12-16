// O estado fica num WeakMap privado do módulo: quem recebe um memento só enxerga `rotulo` e `criadoEm`.
// Os mementos são persistidos porque o servidor não guarda estado entre requisições.

const CAMPOS = ['titulo', 'descricao', 'severidade', 'status', 'orgao_id', 'recomendacao'];

const estados = new WeakMap();

function copiarCampos(origem) {
  const copia = {};
  CAMPOS.forEach((campo) => { copia[campo] = origem[campo] === undefined ? null : origem[campo]; });
  return copia;
}

class AchadoMemento {
  #rotulo;
  #criadoEm;

  constructor(rotulo, estado, criadoEm) {
    this.#rotulo = String(rotulo);
    this.#criadoEm = criadoEm || new Date().toISOString();
    estados.set(this, Object.freeze(copiarCampos(estado)));
    Object.freeze(this);
  }

  get rotulo() { return this.#rotulo; }
  get criadoEm() { return this.#criadoEm; }
}

class Achado {
  #estado;

  constructor(estadoInicial) {
    this.#estado = copiarCampos(estadoInicial);
  }

  // Altera apenas campos conhecidos do achado
  editar(campos) {
    Object.keys(campos || {}).forEach((campo) => {
      if (CAMPOS.includes(campo)) this.#estado[campo] = campos[campo];
    });
  }

  salvar(rotulo) {
    return new AchadoMemento(rotulo, this.#estado);
  }

  restaurar(memento) {
    const congelado = estados.get(memento);
    if (!congelado) throw new TypeError('Memento inválido.');
    this.#estado = { ...congelado }; // Cópia descongelada, para o memento original continuar imutável.
  }

  resumo() {
    return { ...this.#estado };
  }
}

class HistoricoAchado {
  #achado;
  #mementos;

  constructor(achado, mementosIniciais = []) {
    this.#achado = achado;
    this.#mementos = [...mementosIniciais];
  }

  registrar(rotulo) {
    const memento = this.#achado.salvar(rotulo);
    this.#mementos.push(memento);
    return memento;
  }

  desfazer() {
    if (this.#mementos.length === 0) return false;
    this.#achado.restaurar(this.#mementos.pop());
    return true;
  }

  listar() {
    return this.#mementos.map((m) => ({ rotulo: m.rotulo, criadoEm: m.criadoEm }));
  }
}

const persistencia = {
  gravar(db, achadoId, usuarioId, memento) {
    const estado = estados.get(memento);
    if (!estado) throw new TypeError('Memento inválido.');
    db.prepare(
      'INSERT INTO achados_historico (achado_id, rotulo, estado_json, criado_em, usuario_id) VALUES (?, ?, ?, ?, ?)'
    ).run(achadoId, memento.rotulo, JSON.stringify(estado), memento.criadoEm, usuarioId);
  },

  // Do mais antigo para o mais recente, na ordem da pilha.
  carregar(db, achadoId, achado) {
    const linhas = db.prepare('SELECT id, rotulo, estado_json, criado_em FROM achados_historico WHERE achado_id = ? ORDER BY id ASC').all(achadoId);
    const mementos = linhas.map((l) => new AchadoMemento(l.rotulo, JSON.parse(l.estado_json), l.criado_em));
    return new HistoricoAchado(achado, mementos);
  },

  // O mais recente é o mesmo que desfazer() retira da pilha.
  removerUltimo(db, achadoId) {
    db.prepare('DELETE FROM achados_historico WHERE id = (SELECT MAX(id) FROM achados_historico WHERE achado_id = ?)').run(achadoId);
  },
};

module.exports = { Achado, AchadoMemento, HistoricoAchado, persistencia, CAMPOS };
