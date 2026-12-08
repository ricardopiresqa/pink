"""/worktree (extensions/pink-worktree.ts, 1.0.66): cópia de trabalho em ~/.pink/worktrees numa branch pink/<nome>.
Driver: tests/worktree_driver.mjs (git real em pasta temporária; USERPROFILE/HOME apontam para <base>/home).

Cenários (Gherkin):

Funcionalidade: criar

  Cenário: nome fora de [a-z0-9-] até 40 é recusado e nada é criado
    Quando a pessoa digita "../x", "A_b", "a;touch pwned", "a$(touch pwned)", "`x`", vazio, 41 letras ou "Upper"
    Então todos dão erro, nenhum arquivo "pwned" aparece e o git não ganha worktree

  Cenário: fora de repositório git não cria nada
  Cenário: caminho feliz cria a pasta e a branch pink/<nome> e grava o controle; a pasta original não muda de branch
  Cenário: segunda criação na mesma sessão, pasta existente e branch existente são recusadas sem apagar nada
  Cenário: pasta não confiável não roda o /worktree

Funcionalidade: status

  Cenário: status no worktree mostra a pasta e a branch; em pasta alheia diz que não há worktree

Funcionalidade: sair (manter, integrar, descartar)

  Cenário: descartar o próprio worktree só com confirmação; apaga pasta, branch e controle; a original fica intacta
  Cenário: descarte recusado não apaga nada
  Cenário: descartar sem tela não apaga nada
  Cenário: integrar sem conflito faz merge --no-ff e limpa worktree e branch
  Cenário: integrar com conflito não perde trabalho (worktree e branch ficam)
  Cenário: integrar com worktree sujo ou pasta original suja é recusado antes da confirmação
  Cenário: integrar com a pasta original em outra branch é recusado
  Cenário: meta adulterada com caminho "..", ou absoluto fora, branch sem pink/, nome inválido, origin inexistente: ignorada, e descartar não apaga nada
  Cenário: integrar com conflito deixa a pasta original sem merge em andamento e sem linha de comando do git na mensagem
  Cenário: "novo" com argumento sobrando dá aviso de uso e não cria nada
"""
import json
import os
import shutil
import subprocess
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
DRIVER = Path(__file__).with_name("worktree_driver.mjs")


@pytest.fixture(scope="module")
def obs(tmp_path_factory):
    node = shutil.which("node")
    git = shutil.which("git")
    if not node or not git:
        pytest.skip("node ou git não instalados")
    base = tmp_path_factory.mktemp("wt")
    (base / "home").mkdir()
    env = dict(os.environ)
    env["PINK_DEPS_DIR"] = str(Path(os.environ.get("PINK_DEPS_DIR", r"C:\Users\rixar\.thoth\pink\node_modules")))
    env["USERPROFILE"] = str(base / "home")
    env["HOME"] = str(base / "home")
    done = subprocess.run([node, str(DRIVER), str(ROOT), str(base)], capture_output=True, text=True, encoding="utf-8",
                          timeout=300, check=False, stdin=subprocess.DEVNULL, env=env, cwd=str(ROOT))
    line = [l for l in done.stdout.splitlines() if l.startswith("{")]
    assert line, f"driver sem saída JSON: {done.stderr[-800:]}"
    return json.loads(line[-1])


# criar
def test_nomes_invalidos_sao_recusados_e_nada_e_criado(obs):
    # "a;touch pwned" vira nome "a;touch" + argumento sobrando: aviso de uso em vez de erro de nome; o que importa é não criar nada
    assert len(obs["w1_levels"]) == 8
    assert all(level in ("error", "warning") for level in obs["w1_levels"])
    assert obs["w1_pwned_created"] is False
    assert obs["w1_root_entries"] == []
    assert obs["w1_worktree_count"] == 1


def test_argumento_sobrando_e_recusado_com_aviso_de_uso(obs):
    # corrigido: "novo ok-extra zzz" dá aviso de uso e não cria nada
    assert obs["w1_extra_arg_level"] == "warning"
    assert obs["w1_extra_arg_dir"] is False


def test_fora_de_repositorio_nao_cria_nada(obs):
    assert "não é um repositório git" in obs["w2_text"]
    assert obs["w2_root_created"] is False


def test_caminho_feliz_cria_branch_pink_e_controle(obs):
    assert obs["w3_level"] == "info"
    assert obs["w3_dir_exists"] is True
    assert obs["w3_branch_exists"] is True
    assert obs["w3_meta_branch"] == "pink/ok-1"
    assert obs["w3_origin_branch_unchanged"] is True


def test_segunda_criacao_na_sessao_e_recusada(obs):
    assert "Já há um worktree desta sessão" in obs["w4_same_session_text"]


def test_pasta_existente_e_branch_existente_sao_recusadas(obs):
    assert "já existe" in obs["w4_dup_dir_text"]
    assert "A branch pink/ok-2 já existe" in obs["w4_dup_branch_text"]
    assert obs["w4_ok2_dir_created"] is False


def test_pasta_nao_confiavel_nao_roda(obs):
    assert "Pasta não confiável" in obs["w5_text"]
    assert obs["w5_dir_created"] is False


# status
def test_status_no_worktree_e_em_pasta_alheia(obs):
    assert "pink/ok-1" in obs["w6_worktree_text"]
    assert "Nenhum worktree do Pink nesta pasta" in obs["w6_unrelated_text"]


# sair: descartar
def test_descartar_so_com_confirmacao_e_apaga_o_proprio(obs):
    assert obs["w7_confirm_calls"] == 1
    assert obs["w7_dir_gone"] is True
    assert obs["w7_branch_gone"] is True
    assert obs["w7_meta_gone"] is True
    assert obs["w7_origin_file_intact"] is True


def test_descarte_recusado_nao_apaga(obs):
    assert "nada foi apagado" in obs["w8_text"]
    assert obs["w8_dir_kept"] is True
    assert obs["w8_branch_kept"] is True


def test_descartar_sem_tela_nao_apaga(obs):
    assert obs["w9_confirm_calls"] == 0
    assert obs["w9_dir_kept"] is True


# sair: integrar
def test_integrar_sem_conflito_faz_merge_e_limpa(obs):
    assert obs["w10_level"] == "info"
    assert obs["w10_origin_has_file"] is True
    assert obs["w10_dir_gone"] is True
    assert obs["w10_branch_gone"] is True
    assert obs["w10_merge_commit"].startswith("Integra pink/ok-7")


def test_integrar_com_conflito_nao_perde_trabalho(obs):
    assert "nada foi apagado" in obs["w11_text"]
    assert obs["w11_dir_kept"] is True
    assert obs["w11_branch_kept"] is True
    assert obs["w11_wt_content"] == "mudança do worktree\n"
    assert obs["w11_branch_commit_reachable"] is True


def test_conflito_nao_deixa_a_original_em_merge(obs):
    # corrigido: merge --abort na pasta original; sem MERGE_HEAD e sem arquivo em conflito
    assert obs["w11_origin_unmerged"] is False
    assert obs["w11_merge_in_progress"] is False


def test_conflito_mostra_mensagem_sem_linha_do_git(obs):
    text = obs["w11_text"]
    assert text.startswith("Conflito ao integrar: nada foi perdido e nada foi apagado")
    assert "git" not in text.lower() and "Command failed" not in text


def test_integrar_com_worktree_sujo_e_recusado_antes_da_confirmacao(obs):
    assert "mudanças não commitadas no worktree" in obs["w12_text"]
    assert obs["w12_confirm_calls"] == 0
    assert obs["w12_head_same"] is True


def test_integrar_com_original_suja_e_recusado(obs):
    assert "mudanças não commitadas" in obs["w13_text"]
    assert obs["w13_confirm_calls"] == 0
    assert obs["w13_head_same"] is True


def test_integrar_com_original_em_outra_branch_e_recusado(obs):
    assert "não em master" in obs["w14_text"] or "não em main" in obs["w14_text"]
    assert obs["w14_confirm_calls"] == 0


def test_meta_com_dotdot_nao_apaga_worktree_alheio(obs):
    # corrigido: a meta é validada (dir resolvido dentro de ROOT\projeto\nome); com ".." ela é ignorada
    assert obs["w15_outside_exists"] is True
    assert obs["w15_work_file_exists"] is True
    assert obs["w15_branch_exists"] is True
    assert obs["w15_confirm_calls"] == 0


@pytest.mark.parametrize("case", ["a", "b", "c", "d", "e"])
def test_metas_invalidas_nunca_apagam_nada(obs, case):
    # a: dir com ".." | b: dir absoluto fora do ROOT | c: branch sem pink/ | d: nome com caractere inválido | e: origin inexistente
    assert obs["w16_dirs_kept"][case] is True
    assert obs["w16_branches_kept"][case] is True


def test_metas_invalidas_nao_pedem_confirmacao(obs):
    assert obs["w16_confirm_calls"] == 0
