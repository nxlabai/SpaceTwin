import type { Category } from '../../cad/profile/profile.ts';
import type { ReviewCode } from '../../cad/recognize/recognize.ts';
import type { FloorPlan } from '../../core/schema/index.ts';
import type { Progress } from '../../runtime/read-drawing.ts';
import type { Lang } from '../lang.ts';
import type { ProblemCode } from '../project.ts';

export type Tool = 'select' | 'split' | 'wall' | 'opening' | 'space';
export type ListName = 'review' | 'spaces' | 'areas' | 'layers' | 'blocks' | 'revision';
type OpeningKind = FloorPlan['openings'][number]['kind'];
type ItemCategory = FloorPlan['items'][number]['category'];

/** Uses a space can have. The rendered plan chooses its floor by them. */
export const SPACE_TYPES = ['unspecified', 'office', 'meeting', 'lobby', 'corridor', 'production', 'cleanroom', 'storage', 'mechanical', 'restroom', 'stairs', 'elevator', 'rest', 'exhibition'] as const;
export const CATEGORIES = ['wall', 'column', 'door', 'window', 'shutter', 'furniture', 'fixture', 'equipment', 'lighting', 'room-tag', 'boundary', 'ignore'] as const satisfies readonly Category[];
export const ITEM_CATEGORIES = ['furniture', 'fixture', 'equipment', 'lighting'] as const satisfies readonly ItemCategory[];
export const OPENING_KINDS = ['door', 'window', 'shutter', 'open'] as const satisfies readonly OpeningKind[];

interface ReviewText {
  readonly file: string;
  readonly open: string;
  readonly openHint: string;
  readonly save: string;
  readonly undo: string;
  readonly redo: string;
  readonly example: string;
  readonly changes: (n: number) => string;
  readonly unsaved: string;
  readonly stage: Readonly<Record<Progress['stage'], string>>;
  readonly cancel: string;
  readonly waitRevise: string;
  readonly waitOpen: string;
  readonly revise: string;
  readonly openNew: string;
  readonly openAnyway: string;
  readonly leave: string;
  readonly problem: Readonly<Record<ProblemCode, string>>;
  readonly tools: string;
  readonly tool: Readonly<Record<Tool, string>>;
  readonly toolHint: Readonly<Record<Tool, string>>;
  readonly keys: string;
  readonly finish: string;
  readonly removePoint: string;
  readonly thickness: string;
  readonly width: string;
  readonly kind: string;
  readonly drawingLines: string;
  readonly showAll: string;
  readonly lists: string;
  readonly list: Readonly<Record<ListName, string>>;
  readonly review: Readonly<Record<ReviewCode, string>>;
  readonly reviewDone: string;
  readonly accept: string;
  readonly chosen: string;
  readonly nothingChosen: string;
  readonly several: string;
  readonly totalArea: string;
  readonly merge: string;
  readonly mergeAcross: string;
  readonly group: string;
  readonly ungroup: string;
  readonly groupedWith: string;
  readonly confirm: string;
  readonly exclude: string;
  readonly restore: string;
  readonly remove: string;
  readonly number: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly spaceType: string;
  readonly type: Readonly<Record<(typeof SPACE_TYPES)[number], string>>;
  readonly apply: string;
  readonly statedArea: string;
  readonly around: string;
  readonly length: string;
  readonly between: string;
  readonly outdoor: string;
  readonly category: Readonly<Record<Category, string>>;
  readonly noCategory: string;
  readonly openingKind: Readonly<Record<OpeningKind, string>>;
  readonly element: Readonly<Record<'wall' | 'column' | 'boundary' | 'leak' | 'item', string>>;
  readonly size: string;
  readonly allPlacements: (n: number) => string;
  readonly notAnItem: string;
  readonly areasHint: string;
  readonly match: string;
  readonly matched: (n: number, all: number) => string;
  readonly fit: string;
  readonly fitAll: string;
  readonly makeSpace: string;
  readonly noAreas: string;
  readonly layersHint: string;
  readonly noLayers: string;
  readonly noBlocks: string;
  readonly filter: string;
  readonly layer: string;
  readonly objects: string;
  readonly meaning: string;
  readonly readAgain: string;
  readonly rulesChanged: string;
  readonly block: string;
  readonly changeKind: Readonly<Record<'added' | 'removed' | 'changed', string>>;
  readonly revisionSame: string;
  readonly asideHint: string;
  readonly changedHint: string;
  readonly discard: string;
  readonly command: Readonly<Record<string, string>>;
}

export const REVIEW_TEXT: Readonly<Record<Lang, ReviewText>> = {
  ko: {
    file: '도면과 저장 파일',
    open: '파일 열기',
    openHint: 'DXF 도면이나 저장한 파일(.spacetwin.json)을 엽니다. 도면용 규칙 파일(.json)을 함께 골라도 됩니다. 파일은 이 브라우저 안에서만 읽고 어디로도 보내지 않습니다.',
    save: '파일로 저장', undo: '되돌리기', redo: '다시 하기',
    example: '예시 공장',
    changes: (n) => `수정 ${String(n)}건`,
    unsaved: '저장하지 않음',
    stage: { read: '도면 읽는 중', expand: '블록 펼치는 중', walls: '벽과 문 찾는 중', spaces: '공간 나누는 중', outlines: '윤곽 맞추는 중', underlay: '화면에 그릴 선 준비 중' },
    cancel: '취소',
    waitRevise: '지금 열려 있는 도면의 개정본이면 수정한 내용과 공간 ID를 이어받습니다.',
    waitOpen: '저장하지 않은 수정이 사라집니다.',
    revise: '개정본으로 이어받기', openNew: '새 도면으로 열기', openAnyway: '저장하지 않고 열기', leave: '열지 않기',
    problem: {
      missing: '고치려는 요소가 평면에 없습니다.', 'no-division': '그린 선이 이 공간을 둘로 나누지 않습니다. 벽에서 벽까지 이어 주세요.',
      apart: '두 공간이 맞닿아 있지 않아 합칠 수 없습니다. 사이의 벽을 빼거나, 묶기로 한 구역으로 만들어 주세요.', 'number-taken': '같은 실번호를 쓰는 공간이 이미 있습니다.',
      'no-wall': '가까운 곳에 벽이 없습니다. 벽 위를 골라 주세요.', 'no-room': '그 자리에는 이 폭이 들어가지 않습니다. 폭을 줄이거나 다른 곳을 골라 주세요.',
      'one-space': '벽 양쪽이 같은 공간이라 문이나 창을 둘 수 없습니다.', overlap: '그 자리를 이미 다른 공간이 쓰고 있습니다.', 'too-small': '너무 작거나, 그 자리에 빈 바닥이 없습니다.',
      nothing: '바꿀 것이 없습니다. 이미 그렇게 되어 있거나 더 맞출 수 없습니다.',
      'not-json': '파일이 깨져 읽을 수 없습니다.', unknown: '알 수 없는 파일입니다. DXF 도면이나 이 화면에서 저장한 파일을 골라 주세요.', invalid: '저장 파일의 내용이 규격과 맞지 않습니다.',
      'bad-profile': '규칙 파일의 내용이 규격과 맞지 않습니다.', 'too-many': '도면은 한 번에 하나만 열 수 있습니다.',
      'is-dwg': 'DWG는 브라우저에서 읽을 수 없습니다. PC에서 npm run cad:convert 명령으로 DXF로 바꾼 뒤 열어 주세요.',
      'not-dxf': 'DXF 파일이 아닙니다.', 'binary-dxf': '이진 DXF는 읽을 수 없습니다. ASCII DXF로 저장해 주세요.', 'bad-group-code': 'DXF 파일이 아니거나 내용이 깨졌습니다.',
      'too-large': '블록을 펼치면 객체가 너무 많아 멈췄습니다.', cancelled: '읽기를 취소했습니다.', unreadable: '파일을 읽을 수 없습니다. 옮기거나 지웠는지 확인하고 다시 골라 주세요.',
      failed: '예상하지 못한 문제로 멈췄습니다. 메모리가 부족했을 수 있습니다.', broken: '평면에 문제가 있어 저장하지 않았습니다. 되돌리기로 마지막 수정을 취소한 뒤 다시 저장해 주세요.',
    },
    tools: '도구',
    tool: { select: '고르기', split: '공간 나누기', wall: '벽 추가', opening: '문·창 추가', space: '공간 추가' },
    toolHint: {
      select: '공간, 벽, 문, 경계, 설비를 눌러 고릅니다. Shift를 누르고 누르면 공간을 여러 개 고릅니다.',
      split: '고른 공간을 가로지르는 선을 찍고 완료를 누릅니다. 선 끝은 벽까지 이어집니다.',
      wall: '벽의 시작과 끝을 찍습니다.', opening: '문이나 창을 둘 벽 위를 누릅니다.',
      space: '빈 바닥의 둘레를 차례로 찍고 완료를 누릅니다. 벽과 다른 공간은 빼고 만듭니다.',
    },
    keys: '끌면 움직이고, Ctrl을 누르고 휠을 돌리면 확대합니다. 키보드: 방향키로 십자선 이동, Enter로 누르기, + −로 확대, Esc로 취소.',
    finish: '완료', removePoint: '마지막 점 지우기',
    thickness: '벽 두께(m)', width: '폭(m)', kind: '종류',
    drawingLines: '도면 선', showAll: '전체 보기',
    lists: '목록',
    list: { review: '확인할 곳', spaces: '공간', areas: '설계자 경계', layers: '레이어', blocks: '가구·설비', revision: '다시 읽은 결과' },
    review: {
      leak: '외부로 열린 곳을 임시로 닫음', divided: '문 없이 이어진 두 공간을 자동으로 나눔', 'shared-space': '한 공간에 실명이 여러 개',
      'unnamed-space': '실명이 없는 공간', 'tag-without-space': '실명은 있는데 공간이 없음', 'duplicate-number': '같은 실번호가 두 번 쓰임',
      'rough-outline': '윤곽이 정확하지 않을 수 있음', 'door-without-wall': '문이 놓인 벽을 찾지 못함', 'opening-without-two-spaces': '문이나 창의 한쪽 공간이 확인되지 않음',
      'item-without-space': '가구나 설비가 공간 밖에 있음',
    },
    reviewDone: '확인할 곳이 없습니다.', accept: '이대로 두기',
    chosen: '고른 것', nothingChosen: '평면이나 목록에서 고르면 여기에서 고칠 수 있습니다.',
    several: '여러 공간', totalArea: '면적 합계', merge: '한 공간으로 합치기', mergeAcross: '경계를 없애고 합치기', group: '한 구역으로 묶기', ungroup: '묶음 풀기', groupedWith: '한 구역으로 묶은 공간',
    confirm: '확인함', exclude: '제외', restore: '다시 넣기', remove: '삭제',
    number: '실번호', nameKo: '이름', nameEn: '영문 이름', spaceType: '용도',
    type: {
      unspecified: '정하지 않음', office: '사무', meeting: '회의', lobby: '로비·홀', corridor: '복도', production: '생산 구역', cleanroom: '클린룸', storage: '창고·하역장', mechanical: '기계실·전기실',
      restroom: '화장실·탈의실', stairs: '계단', elevator: '승강기', rest: '식사·휴게', exhibition: '전시·쇼룸',
    },
    apply: '적용', statedArea: '도면에 적힌 면적', around: '이 공간의 문과 경계', length: '길이', between: '양쪽 공간', outdoor: '외부',
    category: {
      wall: '벽', column: '기둥', door: '문', window: '창', shutter: '셔터', furniture: '가구', fixture: '위생기구', equipment: '설비', lighting: '조명', 'room-tag': '실명', boundary: '면적 경계', ignore: '쓰지 않음',
    },
    noCategory: '규칙 없음',
    openingKind: { door: '문', window: '창', shutter: '셔터', open: '트인 곳' },
    element: { wall: '벽', column: '기둥', boundary: '벽 없이 나눈 경계', leak: '외부로 열린 곳', item: '가구·설비' },
    size: '크기', allPlacements: (n) => `같은 블록 ${String(n)}개에 모두 적용됩니다.`, notAnItem: '가구나 설비가 아님',
    areasHint: '설계자가 도면에 그린 면적 경계와 인식한 공간을 비교합니다. 0.90 이상이면 일치로 봅니다.',
    match: '일치도', matched: (n, all) => `${String(all)}개 중 ${String(n)}개 일치`, fit: '이 경계로 나누기', fitAll: '맞지 않는 곳을 모두 맞추기', makeSpace: '이 경계로 공간 만들기', noAreas: '이 도면에는 설계자가 그린 면적 경계가 없습니다.',
    layersHint: '레이어 이름을 누르면 평면에서 그 선이 강조됩니다. 분류를 바꾼 뒤 다시 인식하면 수정한 내용은 그대로 다시 적용됩니다.',
    noLayers: 'DXF 도면을 열면 레이어별로 무엇을 뜻하는지 바꿀 수 있습니다.', noBlocks: '이 평면에는 가구나 설비가 없습니다.',
    filter: '이름으로 찾기', layer: '레이어', objects: '도형·글자', meaning: '분류', readAgain: '바뀐 분류로 다시 인식', rulesChanged: '분류를 바꿨습니다. 다시 인식해야 평면과 저장 파일에 반영됩니다.',
    block: '블록',
    changeKind: { added: '새로 생김', removed: '없어짐', changed: '달라짐' },
    revisionSame: '공간은 달라진 것이 없습니다.', asideHint: '이 도면에는 적용할 수 없는 수정입니다. 지우지 않고 보관하며, 도면을 다시 읽을 때 다시 적용해 봅니다.', changedHint: '다시 적용했지만 대상 공간의 모양이 전과 다릅니다. 맞는지 확인해 주세요.', discard: '지우기',
    command: {
      status: '확인 또는 제외', describe: '이름과 정보', split: '공간 나누기', merge: '공간 합치기', group: '묶기', ungroup: '묶음 풀기', fit: '경계에 맞추기', 'add-space': '공간 추가', 'add-wall': '벽 추가',
      'remove-wall': '벽 삭제', 'add-opening': '문·창 추가', 'remove-opening': '문·창 삭제', classify: '가구·설비 분류', dismiss: '이대로 두기',
    },
  },
  en: {
    file: 'Drawing and saved file',
    open: 'Open file',
    openHint: 'Opens a DXF drawing or a saved file (.spacetwin.json). You can choose a rules file for the drawing (.json) along with it. Files are read in this browser only and are not sent anywhere.',
    save: 'Save as file', undo: 'Undo', redo: 'Redo',
    example: 'Example factory',
    changes: (n) => (n === 1 ? '1 change' : `${String(n)} changes`),
    unsaved: 'Not saved',
    stage: { read: 'Reading the drawing', expand: 'Expanding blocks', walls: 'Finding walls and doors', spaces: 'Separating spaces', outlines: 'Fitting outlines', underlay: 'Preparing the lines to show' },
    cancel: 'Cancel',
    waitRevise: 'If this is a revision of the open drawing, your changes and the space IDs are carried over.',
    waitOpen: 'Changes that are not saved will be lost.',
    revise: 'Carry over as a revision', openNew: 'Open as a new drawing', openAnyway: 'Open without saving', leave: 'Do not open',
    problem: {
      missing: 'The element to change is not in the plan.', 'no-division': 'The line does not divide this space. Draw it from wall to wall.',
      apart: 'The spaces do not touch, so they cannot be joined. Remove the wall between them, or group them as one zone.', 'number-taken': 'Another space already has this room number.',
      'no-wall': 'There is no wall nearby. Please pick a place on a wall.', 'no-room': 'This width does not fit there. Make it smaller or pick another place.',
      'one-space': 'The same space is on both sides of the wall, so no door or window can stand there.', overlap: 'Another space already covers that floor.', 'too-small': 'Too small, or there is no free floor in that place.',
      nothing: 'Nothing to change. It is like that already, or it cannot be fitted any better.',
      'not-json': 'The file is damaged and cannot be read.', unknown: 'Unknown file. Please choose a DXF drawing or a file saved on this page.', invalid: 'The content of the saved file breaks the format.',
      'bad-profile': 'The content of the rules file breaks the format.', 'too-many': 'Only one drawing can be opened at a time.',
      'is-dwg': 'Browsers cannot read DWG. Convert it to DXF on your computer with npm run cad:convert, then open that.',
      'not-dxf': 'This is not a DXF file.', 'binary-dxf': 'Binary DXF cannot be read. Please save it as ASCII DXF.', 'bad-group-code': 'This is not a DXF file, or it is damaged.',
      'too-large': 'Stopped, because the blocks expand to too many objects.', cancelled: 'Reading was cancelled.', unreadable: 'The file cannot be read. Check whether it was moved or deleted, then choose it again.',
      failed: 'Stopped by an unexpected problem. The memory may have run out.', broken: 'The plan has a fault, so nothing was saved. Undo the last change, then save again.',
    },
    tools: 'Tools',
    tool: { select: 'Pick', split: 'Divide space', wall: 'Add wall', opening: 'Add door or window', space: 'Add space' },
    toolHint: {
      select: 'Click a space, wall, door, boundary or machine to pick it. Hold Shift to pick several spaces.',
      split: 'Click a line across the picked space, then press Done. Its ends go on to the walls.',
      wall: 'Click the start and the end of the wall.', opening: 'Click the wall where the door or window belongs.',
      space: 'Click around the free floor, then press Done. Walls and other spaces are left out.',
    },
    keys: 'Drag to move, hold Ctrl and turn the wheel to zoom. Keyboard: arrows move the cross, Enter clicks, + − zoom, Esc cancels.',
    finish: 'Done', removePoint: 'Remove last point',
    thickness: 'Wall thickness (m)', width: 'Width (m)', kind: 'Kind',
    drawingLines: 'Drawing lines', showAll: 'Show all',
    lists: 'Lists',
    list: { review: 'To check', spaces: 'Spaces', areas: 'Designer’s areas', layers: 'Layers', blocks: 'Furniture, equipment', revision: 'After reading again' },
    review: {
      leak: 'Closed an opening to the outside for now', divided: 'Divided two spaces that are open to each other', 'shared-space': 'Several room names in one space',
      'unnamed-space': 'Space without a room name', 'tag-without-space': 'Room name without a space', 'duplicate-number': 'Room number used twice',
      'rough-outline': 'Outline may not be exact', 'door-without-wall': 'No wall found for a door', 'opening-without-two-spaces': 'One side of a door or window is unknown',
      'item-without-space': 'Furniture or equipment outside of the spaces',
    },
    reviewDone: 'Nothing left to check.', accept: 'Leave as it is',
    chosen: 'Picked', nothingChosen: 'Pick something on the plan or in a list to change it here.',
    several: 'Several spaces', totalArea: 'Total area', merge: 'Join into one space', mergeAcross: 'Remove and join the spaces', group: 'Group as one zone', ungroup: 'Undo the group', groupedWith: 'Grouped as one zone with',
    confirm: 'Confirm', exclude: 'Exclude', restore: 'Bring back', remove: 'Delete',
    number: 'Room number', nameKo: 'Name', nameEn: 'English name', spaceType: 'Use',
    type: {
      unspecified: 'Not decided', office: 'Office', meeting: 'Meeting', lobby: 'Lobby, hall', corridor: 'Corridor', production: 'Production', cleanroom: 'Clean room', storage: 'Storage, loading', mechanical: 'Mechanical, electrical',
      restroom: 'Restroom, changing', stairs: 'Stairs', elevator: 'Lift', rest: 'Dining, rest', exhibition: 'Exhibition',
    },
    apply: 'Apply', statedArea: 'Area written in the drawing', around: 'Doors and boundaries of this space', length: 'Length', between: 'Between', outdoor: 'outside',
    category: {
      wall: 'Wall', column: 'Column', door: 'Door', window: 'Window', shutter: 'Shutter', furniture: 'Furniture', fixture: 'Sanitary fixture', equipment: 'Equipment', lighting: 'Lighting', 'room-tag': 'Room name', boundary: 'Area outline', ignore: 'Not used',
    },
    noCategory: 'No rule',
    openingKind: { door: 'Door', window: 'Window', shutter: 'Shutter', open: 'Open passage' },
    element: { wall: 'Wall', column: 'Column', boundary: 'Boundary without a wall', leak: 'Opening to the outside', item: 'Furniture, equipment' },
    size: 'Size', allPlacements: (n) => `Applies to all ${String(n)} placements of this block.`, notAnItem: 'Neither furniture nor equipment',
    areasHint: 'Compares the areas the designer outlined in the drawing with the recognised spaces. From 0.90 they count as matching.',
    match: 'Match', matched: (n, all) => `${String(n)} of ${String(all)} match`, fit: 'Divide along it', fitAll: 'Fit all that do not match', makeSpace: 'Make a space of it', noAreas: 'The designer outlined no areas in this drawing.',
    layersHint: 'Click a layer to highlight its lines on the plan. After you change what a layer means and recognise again, your changes are applied again.',
    noLayers: 'Open a DXF drawing to change what its layers mean.', noBlocks: 'This plan has no furniture or equipment.',
    filter: 'Find by name', layer: 'Layer', objects: 'Objects', meaning: 'Meaning', readAgain: 'Recognise again with these', rulesChanged: 'Layers have a new meaning. Recognise again to use it for the plan and the saved file.',
    block: 'Block',
    changeKind: { added: 'New', removed: 'Gone', changed: 'Different' },
    revisionSame: 'No space is different.', asideHint: 'This drawing does not allow these changes. They are kept, and tried again when a drawing is read again.', changedHint: 'These changes were made again, but the space has another shape than before. Please check them.', discard: 'Discard',
    command: {
      status: 'Confirm or exclude', describe: 'Name and details', split: 'Divide space', merge: 'Join spaces', group: 'Group', ungroup: 'Undo group', fit: 'Fit to outline', 'add-space': 'Add space', 'add-wall': 'Add wall',
      'remove-wall': 'Delete wall', 'add-opening': 'Add door or window', 'remove-opening': 'Delete door or window', classify: 'Furniture and equipment', dismiss: 'Leave as it is',
    },
  },
};
