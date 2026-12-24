import { useEffect, useState } from 'react';
import { useMatters } from '../context/MatterContext';

/**
 * The matter a screen works on: the one picked on the screen, otherwise the matter opened at the top of the app when
 * it is in this screen's list. Opening another matter at the top moves the screen to it, so nothing is saved to the
 * wrong case.
 */
export function useCaseChoice(list) {
  const { activeMatter } = useMatters();
  const openId = activeMatter?.id || '';
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    if (openId) setPicked(null);
  }, [openId]);

  return [picked ?? (list.some((m) => m.id === openId) ? openId : ''), setPicked];
}

/** The matter meant when only a client is picked: the client's one matter, or the open one if it is theirs; else none. */
export function matterOfClient(matters, clientId, openId) {
  const own = matters.filter((m) => m.clientId === clientId);
  return (own.length === 1 ? own[0] : own.find((m) => m.id === openId))?.id || '';
}
