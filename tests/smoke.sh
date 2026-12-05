#!/usr/bin/env bash
# Teste rápido de fumaça. Uso: tests/smoke.sh http://127.0.0.1:8081 admin@email senha
B=${1:-http://127.0.0.1:8081}; E=${2:-admin@teste.com}; P=${3:-SenhaAdmin123}; J=$(mktemp); fail=0
curl -s -c $J -b $J -o /dev/null $B/login
curl -s -c $J -b $J -H "Origin: $B" -o /dev/null -d "email=$E&password=$P" $B/login
check() { code=$(curl -s -b $J -o /tmp/smoke.out -w "%{http_code}" "$B$1"); if [ "$code" != "$2" ]; then echo "FALHOU $1 -> $code (esperado $2)"; fail=1; fi; }
for p in /aluno /admin /admin/alunos /admin/matriculas /admin/matriculas/nova /admin/cursos /admin/pagamentos /admin/resultados /admin/certificados /admin/presenca /admin/configuracoes /admin/entregas /verificar /matricula /conta; do check $p 200; done
for id in $(curl -s -b $J $B/admin/cursos | grep -o '/admin/cursos/[0-9]*' | sort -u | head -3); do check $id 200; check $id/conteudo 200; check $id/prova 200; check $id/aovivo 200; check $id/exercicios 200; check $id/notas 200; done
check /nao-existe 404
[ $fail = 0 ] && echo "OK: tudo respondeu como esperado" || exit 1
