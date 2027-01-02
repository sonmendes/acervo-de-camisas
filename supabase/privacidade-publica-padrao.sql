-- Acervo público por padrão (pedido do Anderson em 2027-01-02).
-- Só muda o padrão de contas NOVAS; quem já tem conta mantém a
-- privacidade atual e pode trocar no Perfil quando quiser.
alter table public.profiles alter column privacy set default 'public';
