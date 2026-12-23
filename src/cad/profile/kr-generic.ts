import type { Profile } from './profile.ts';

/** Starting point for Korean architectural drawings, from common layer names. Copy it and add rules for a drawing in work/. */
export const KR_GENERIC: Profile = {
  id: 'kr-generic',
  layers: [
    { match: '^DEFPOINTS?$|DIM|HAT(CH)?\\d*$|HACH|^SYM|LEVEL|^LEV$|MARK|^CEN(TER)?$|TEXT|ANNO|치수|해치', category: 'ignore' },
    { match: 'ROOM|^ROM$|RM[-_ ]?(NAME|NO|TAG)|실명', category: 'room-tag' },
    { match: 'AREA|면적', category: 'boundary' },
    { match: 'FUR(N|NITURE)?([^A-Z]|$)|가구|LOCKER|락카', category: 'furniture' },
    { match: 'TOILET|(^|[-_ .])WC$|SANITARY|위생|변기', category: 'fixture' },
    { match: 'SHUTTER|(^|[-_ .])SHT\\d*$|셔터', category: 'shutter' },
    { match: 'DOOR|(^|[-_ .])DOR\\d*|(^|[-_ .])DR$|출입문', category: 'door' },
    { match: 'WINDOW|(^|[-_ .])WIN\\d*|GLASS|GLAZ|CURTAIN|창호', category: 'window' },
    { match: '(^|[-_ .])COL(UMN)?S?\\d*$|기둥', category: 'column' },
    { match: 'WALL|PANEL|(^|[-_ .])GYP|PARTITION|BRICK|벽체|조적', category: 'wall' },
    { match: 'LIGHT|LAMP|조명', category: 'lighting' },
    { match: '(^|[-_ .])EQ(UIP(MENT)?)?$|설비|장비|기계', category: 'equipment' },
  ],
  blocks: [],
  labels: {
    number: '^[A-Z]{0,3}[-.]?\\d{2,4}[A-Z]?([-.]\\d{1,3})?$',
    ceiling: '^(?:(?:C\\.?\\s?H\\.?|천장고|반자높이)\\s*[:=.]?\\s*)?(\\d{1,2}[,.]\\d{1,3}|\\d{4,5})\\s*(?:mm|m)?$',
    area: '^(?=.*(?:㎡|m2|m²))(?:면적|A(?:REA)?)?\\s*(?:\\((?:㎡|m2|m²)\\))?\\s*[:=]?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:㎡|m2|m²)?$',
    openingSize: '(\\d[\\d,]{2,5})\\s*[x×*]\\s*(\\d[\\d,]{2,5})',
  },
  limitsM: {
    wallThickness: [0.03, 0.6], wallLayer: 0.3, snap: 0.12, openingWidth: [0.4, 8], neck: 2.5, doorFrame: 0.3, columnSize: 2, itemSize: 12,
  },
  minSpaceM2: 1,
  maxCavityM2: 4,
  assumed: {
    ceilingHeightM: 2.7, wallThicknessM: 0.1, doorHeightM: 2.1, windowHeightM: 1.5, windowSillM: 0.9,
    itemHeightM: { furniture: 0.75, fixture: 0.8, equipment: 2, lighting: 0.1 },
    floorFinish: 'unspecified', wallFinish: 'unspecified',
  },
};
