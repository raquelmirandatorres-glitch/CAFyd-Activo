export interface User {
  id: number;
  name: string;
  total_km_walk: number;
  total_km_bike: number;
  credits_earned: number;
  avatar?: string;
}

export interface Activity {
  id: number;
  user_id: number;
  type: 'walk' | 'bike';
  distance: number;
  duration: number;
  date: string;
  path?: [number, number][];
  is_valid?: boolean;
}

export interface Reward {
  id: number;
  name: string;
  km_required: number;
  type: 'cafeteria' | 'credits' | 'raffle';
}
