import {
  buildCrossroadShoppingDistrictMap,
  MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  type ArenaMapData,
} from './CrossroadShoppingDistrictMap';

export { MAP_ID_CROSSROAD_SHOPPING_DISTRICT, type ArenaMapData };

export type MapId = typeof MAP_ID_CROSSROAD_SHOPPING_DISTRICT;

export interface MapDescriptor {
  id: MapId;
  nameKey: string;
  size: { width: number; depth: number };
  build: () => ArenaMapData;
}

/**
 * Reusable Map Asset Registry — other stages or modes can reference any map by its ID.
 */
export const MAP_REGISTRY: Record<MapId, MapDescriptor> = {
  [MAP_ID_CROSSROAD_SHOPPING_DISTRICT]: {
    id: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
    nameKey: 'ui:maps.crossroadShoppingDistrict',
    size: { width: 200, depth: 200 },
    build: buildCrossroadShoppingDistrictMap,
  },
};

export function createArenaMap(mapId: MapId = MAP_ID_CROSSROAD_SHOPPING_DISTRICT): ArenaMapData {
  return MAP_REGISTRY[mapId].build();
}
