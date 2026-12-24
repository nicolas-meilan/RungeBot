import { describe, expect, it } from 'vitest';
import { dropToolCalls, findBracketMistake, repairTemplate } from '@runge-bot/core/services/aiHelper/templateRepair';

// The mistakes small models made in real conversations.

const ADD = '{addlistitem=(cola, {"key":"{USER.username}","value":"{USER.displayName}"})}';

describe('repairTemplate', () => {
  it.each([
    // What is right stays as it is.
    ...[
      'Hola {USER.displayName}, a and/or b (c)',
      `{if=(${ADD} == true / Dentro / Ya estabas)}`,
      '{if=({LIST.puntos.find({USER.username}).value} == void / 0 / {LIST.puntos.find({USER.username}).value})}',
      '{math=(({DATA.viewers} * 2) + 1)} {separator=({LIST.cola.value}, ", ")}',
    ].map((template) => [template, template]),
    ['{if=(addlistitem=(cola, {USER.username}) == true / Sí / No)}', '{if=({addlistitem=(cola, {USER.username})} == true / Sí / No)}'],
    ['{silent=(cleanlist=(cola))}Listo', '{silent=({cleanlist=(cola)})}Listo'],
    ['cleanlist=(cola)', '{silent=({cleanlist=(cola)})}'],
    [`¡Adentro! ${ADD}`, `¡Adentro! {silent=(${ADD})}`],
    ['{if=({LIST.cola.value.length} > 0) / Hay / No hay', '{if=({LIST.cola.value.0} != void / Hay / No hay)}'],
    ['{if=(1 == 1 / {cleanlist=(cola)} / no)}', '{if=(1 == 1 / {silent=({cleanlist=(cola)})} / no)}'],
    [`{if=(${ADD})/Dentro/Ya estabas}`, `{if=(${ADD} == true /Dentro/Ya estabas)}`],
    [`{if=(${ADD} == true) / Dentro / Ya estabas)}`, `{if=(${ADD} == true / Dentro / Ya estabas)}`],
    ['{if=({USER.isSub} / Gracias)}', '{if=({USER.isSub} == true / Gracias / )}'],
    ['{if=(LIST.puntos.find("{USER.username}") / tiene / no)}', '{if=({LIST.puntos.find({USER.username})} != void / tiene / no)}'],
    ['{math=(LIST.puntos.value.{USER.username} + 1)}', '{math=({LIST.puntos.find({USER.username}).value} + 1)}'],
    ['{updatelistitem=(puntos, {USER.username}, {"value":{math=({LIST.puntos.find(key={USER.username}).value + 1})})}', '{silent=({updatelistitem=(puntos, {USER.username}, {"value":{math=({LIST.puntos.find({USER.username}).value} + 1)}})})}'],
    ['Van {LIST.cuentas.total.value}', 'Van {LIST.cuentas.find(total).value}'],
    ['{BROADCASTER.displayName}, a tomar agua', '{BROADCASTER}, a tomar agua'],
    ["{if=(1 == 1 / it's / no)}", '{if=(1 == 1 / it’s / no)}'],
  ])('%s', (written, repaired) => {
    expect(repairTemplate(written)).toBe(repaired);
    expect(repairTemplate(repaired)).toBe(repaired);
  });
});

describe('dropToolCalls', () => {
  it.each([
    ['{silent=(save_list(name=frases, items=[{key={USER.username}, value={VALUE}}]))}Guardada', 'Guardada'],
    ['{silent=({cleanlist=(cola)})}Lista', '{silent=({cleanlist=(cola)})}Lista'],
    ['{silent=(save_list(cola)Lista', '{silent=(save_list(cola)Lista'],
  ])('%s', (written, left) => {
    expect(dropToolCalls(written)).toBe(left);
  });
});

describe('findBracketMistake', () => {
  it('says where the brackets stop matching', () => {
    expect(findBracketMistake(`Hola :) {if=(${ADD} == true / Sí (claro) / No)}`)).toBeUndefined();
    expect(findBracketMistake('{if=(1 == 1) then hola}')).toMatch(/parenthesis of \{if=\( closes before "then hola}"/);
    expect(findBracketMistake('{if=(1 == 1 / a / b')).toBe('"(1 == 1 / a / b" is never closed with ).');
    expect(findBracketMistake('{if=(1 == 1 / a / b}')).toMatch(/a \) is missing before "}", to close "\{if=\(1 == 1/);
    expect(findBracketMistake('{USER.username) a}')).toMatch(/a \) closes nothing/);
    expect(findBracketMistake('{split=({tags}, ",)}')).toMatch(/quote at "",\)}" is never closed/);
  });
});
