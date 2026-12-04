import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import {
  DEFAULT_POWER_ALERT_MODE,
  ELECTRICITY_ROOM_KEY,
  ELECTRICITY_ROOM_NAME,
  POWER_ALERT_MODE_KEY,
} from '../config';

export const POWER_MODE_ALWAYS = 'always';
export const POWER_MODE_LOW = 'low';

let powerMode = DEFAULT_POWER_ALERT_MODE;
let roomName = ELECTRICITY_ROOM_NAME;
let loaded = false;
const listeners = new Set();
const roomListeners = new Set();

function notify() {
  listeners.forEach((listener) => listener());
}

export function getPowerAlertMode() {
  return powerMode;
}

export function subscribePowerAlertMode(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePowerAlertMode() {
  return useSyncExternalStore(
    subscribePowerAlertMode,
    getPowerAlertMode,
    () => DEFAULT_POWER_ALERT_MODE,
  );
}

export async function loadPowerAlertMode() {
  if (loaded) return powerMode;
  loaded = true;
  try {
    const saved = await AsyncStorage.getItem(POWER_ALERT_MODE_KEY);
    if (saved === POWER_MODE_ALWAYS || saved === POWER_MODE_LOW) {
      powerMode = saved;
      notify();
    }
  } catch {
    // Keep the default; this is only a display preference.
  }
  return powerMode;
}

export async function setPowerAlertMode(nextMode) {
  if (nextMode !== POWER_MODE_ALWAYS && nextMode !== POWER_MODE_LOW) return;
  powerMode = nextMode;
  notify();
  try {
    await AsyncStorage.setItem(POWER_ALERT_MODE_KEY, nextMode);
  } catch {
    // Best effort; the runtime value still changes for this session.
  }
}

function notifyRoom() {
  roomListeners.forEach((listener) => listener());
}

export function getElectricityRoomName() {
  return roomName;
}

export function subscribeElectricityRoom(listener) {
  roomListeners.add(listener);
  return () => roomListeners.delete(listener);
}

export function useElectricityRoomName() {
  return useSyncExternalStore(
    subscribeElectricityRoom,
    getElectricityRoomName,
    () => ELECTRICITY_ROOM_NAME,
  );
}

export async function loadElectricityRoomName() {
  try {
    const saved = await AsyncStorage.getItem(ELECTRICITY_ROOM_KEY);
    if (saved) {
      roomName = saved;
      notifyRoom();
    }
  } catch {
    // Keep the build default.
  }
  return roomName;
}

export async function setElectricityRoomName(nextName) {
  const value = String(nextName || '').trim().toUpperCase();
  if (!value) return;
  roomName = value;
  notifyRoom();
  try {
    await AsyncStorage.setItem(ELECTRICITY_ROOM_KEY, value);
  } catch {
    // Best effort; the runtime value still changes for this session.
  }
}
