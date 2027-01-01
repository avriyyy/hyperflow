import { parseSchema } from './kiwi'

// The part of Figma's clipboard format that copies from here use. Names and
// numbers are Figma's own: id:name:type, with * for lists.
export const schemaVersion = 101
const source = `
Message message 1:type:MessageType 2:sessionID:uint 3:ackID:uint
  4:nodeChanges:NodeChange* 6:blobs:Blob* 12:pasteID:int 14:pasteFileKey:string
  19:pasteIsPartiallyOutsideEnclosingFrame:bool 20:pastePageId:GUID
  21:isCut:bool 27:pasteEditorType:EditorType 29:publishedAssetGuids:GUID*
  33:clipboardSelectionRegions:ClipboardSelectionRegion*
ClipboardSelectionRegion message 1:parent:GUID 2:nodes:GUID*
  4:pasteIsPartiallyOutsideEnclosingFrame:bool
  5:focusType:SelectionRegionFocusType
SelectionRegionFocusType enum 0:NONE
GUID struct 1:sessionID:uint 2:localID:uint
EditorType enum 0:DESIGN
Blob struct 1:bytes:byte*
NodeChange message 1:guid:GUID 2:phase:NodePhase 3:parentIndex:ParentIndex
  4:type:NodeType 5:name:string 174:isPublishable:bool 319:key:string
  171:version:string 399:userFacingVersion:string 320:sortPosition:string
  21:fontSize:float 35:textDecoration:TextDecoration 49:styleID:uint
  32:textAlignHorizontal:TextAlignHorizontal
  33:textAlignVertical:TextAlignVertical 40:lineHeight:Number
  41:fontName:FontName 42:textData:TextData 359:derivedTextData:DerivedTextData
  165:letterSpacing:Number 202:fontVersion:string 203:textUserLayoutVersion:uint
  396:textExplicitLayoutVersion:uint 260:fontVariations:FontVariation*
  279:textBidiVersion:uint 6:visible:bool 7:locked:bool 8:opacity:float
  9:blendMode:BlendMode 11:size:Vector 12:transform:Matrix 13:dashPattern:float*
  16:mask:bool 19:backgroundOpacity:float 20:cornerRadius:float
  26:strokeWeight:float 29:strokeAlign:StrokeAlign 30:strokeCap:StrokeCap
  31:strokeJoin:StrokeJoin 38:fillPaints:Paint* 39:strokePaints:Paint*
  43:effects:Effect* 145:rectangleTopLeftCornerRadius:float
  146:rectangleTopRightCornerRadius:float
  147:rectangleBottomLeftCornerRadius:float
  148:rectangleBottomRightCornerRadius:float
  149:rectangleCornerRadiiIndependent:bool
  28:horizontalConstraint:ConstraintType 105:stackMode:StackMode
  107:stackSpacing:float 209:stackHorizontalPadding:float
  210:stackVerticalPadding:float 229:stackPrimarySizing:StackSize
  230:stackPrimaryAlignItems:StackJustify 231:stackCounterAlignItems:StackAlign
  232:stackChildPrimaryGrow:float 233:stackPaddingRight:float
  234:stackPaddingBottom:float 236:stackChildAlignSelf:StackCounterAlign
  269:stackPositioning:StackPositioning 323:stackWrap:StackWrap
  324:stackCounterSpacing:float 325:minSize:OptionalVector
  326:maxSize:OptionalVector 14:autoRename:bool 15:backgroundEnabled:bool
  37:verticalConstraint:ConstraintType 46:textAutoResize:TextAutoResize
  115:frameMaskDisabled:bool 48:vectorData:VectorData 142:internalOnly:bool
  221:stackCounterSizing:StackSize 307:variableConsumptionMap:VariableDataMap
  312:variableSetModes:VariableSetMode* 313:variableSetID:VariableSetID
  314:variableResolvedType:VariableResolvedDataType
  315:variableDataValues:VariableDataValues
VariableDataValues message 1:entries:VariableDataValuesEntry*
VariableDataValuesEntry message 1:modeID:GUID 2:variableData:VariableData
VariableData message 1:value:VariableAnyValue 2:dataType:VariableDataType
  3:resolvedDataType:VariableResolvedDataType
VariableResolvedDataType enum 1:FLOAT 2:STRING 4:COLOR 9:IMAGE 17:VECTOR
VariableDataType enum 1:FLOAT 2:STRING 3:ALIAS 4:COLOR 14:IMAGE 24:VECTOR
VariableAnyValue message 2:textValue:string 3:floatValue:float
  4:alias:VariableID 5:colorValue:Color
Color struct 1:r:float 2:g:float 3:b:float 4:a:float
VariableID message 1:guid:GUID 2:assetRef:AssetRef
AssetRef message 1:key:string 2:version:string
VariableSetID message 1:guid:GUID 2:assetRef:AssetRef
VariableSetMode message 1:id:GUID 2:name:string 3:sortPosition:string
VariableDataMap message 1:entries:VariableDataMapEntry*
VariableDataMapEntry message 2:variableData:VariableData
  3:variableField:VariableField
VariableField enum 5:STACK_SPACING 6:STACK_PADDING_LEFT 7:STACK_PADDING_TOP
  8:STACK_PADDING_RIGHT 9:STACK_PADDING_BOTTOM 12:WIDTH 13:HEIGHT
  14:RECTANGLE_TOP_LEFT_CORNER_RADIUS 15:RECTANGLE_TOP_RIGHT_CORNER_RADIUS
  16:RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS 17:RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS
  23:STACK_COUNTER_SPACING 28:FONT_FAMILY 32:FONT_SIZE
StackSize enum 0:FIXED 2:RESIZE_TO_FIT_WITH_IMPLICIT_SIZE
VectorData message 1:vectorNetworkBlob:uint 2:normalizedSize:Vector
Vector struct 1:x:float 2:y:float
TextAutoResize enum 0:NONE 1:WIDTH_AND_HEIGHT 2:HEIGHT
ConstraintType enum 0:MIN 1:CENTER 2:MAX 3:STRETCH 4:SCALE
OptionalVector message 1:value:Vector
StackWrap enum 1:WRAP
StackPositioning enum 0:AUTO 1:ABSOLUTE
StackCounterAlign enum 0:MIN 1:CENTER 2:MAX 3:STRETCH 4:AUTO
StackAlign enum 0:MIN 1:CENTER 2:MAX
StackJustify enum 0:MIN 1:CENTER 2:MAX 4:SPACE_BETWEEN
StackMode enum 0:NONE 1:HORIZONTAL 2:VERTICAL
Effect message 1:type:EffectType 3:offset:Vector 4:radius:float 5:visible:bool
  6:blendMode:BlendMode 7:spread:float 8:showShadowBehindNode:bool
  10:colorVar:VariableData 14:count:uint 18:order:RepeatOrder 2:color:Color
  27:opacity:float 55:id:GUID
RepeatOrder enum
BlendMode enum 1:NORMAL 2:DARKEN 3:MULTIPLY 5:COLOR_BURN 6:LIGHTEN 7:SCREEN
  9:COLOR_DODGE 10:OVERLAY 11:SOFT_LIGHT 12:HARD_LIGHT 13:DIFFERENCE
  14:EXCLUSION 15:HUE 16:SATURATION 17:COLOR 18:LUMINOSITY
EffectType enum 0:INNER_SHADOW 1:DROP_SHADOW 2:FOREGROUND_BLUR
  3:BACKGROUND_BLUR
Paint message 1:type:PaintType 2:color:Color 3:opacity:float 4:visible:bool
  5:blendMode:BlendMode 6:stops:ColorStop* 7:transform:Matrix 8:image:Image
  10:imageScaleMode:ImageScaleMode 11:rotation:float 12:scale:float
  19:originalImageWidth:uint 20:originalImageHeight:uint
  21:colorVar:VariableData 32:id:GUID
ImageScaleMode enum 0:STRETCH 1:FIT 2:FILL
Image message 1:hash:byte* 2:name:string 3:dataBlob:uint
Matrix struct 1:m00:float 2:m01:float 3:m02:float 4:m10:float 5:m11:float
  6:m12:float
ColorStop struct 1:color:Color 2:position:float
PaintType enum 0:SOLID 1:GRADIENT_LINEAR 2:GRADIENT_RADIAL 3:GRADIENT_ANGULAR
  5:IMAGE
StrokeJoin enum 0:MITER 1:BEVEL 2:ROUND
StrokeCap enum 0:NONE 1:ROUND 2:SQUARE
StrokeAlign enum 0:CENTER 1:INSIDE 2:OUTSIDE
FontVariation message 3:value:float
Number struct 1:value:float 2:units:NumberUnits
NumberUnits enum 0:RAW 2:PERCENT
TextDecoration enum 0:NONE 1:UNDERLINE 2:STRIKETHROUGH
Decoration message 1:rects:Rect* 2:styleID:uint
Rect struct 1:x:float 2:y:float 3:w:float 4:h:float
DerivedTextData message 1:layoutSize:Vector 2:baselines:Baseline*
  3:glyphs:Glyph* 4:decorations:Decoration* 6:fontMetaData:FontMetaData* 8:truncationStartIndex:int
  9:truncatedHeight:float 10:logicalIndexToCharacterOffsetMap:float*
  12:derivedLines:DerivedTextLineData*
DerivedTextLineData message 1:directionality:Directionality
Directionality enum 0:LTR
FontMetaData message 1:key:FontName 2:fontLineHeight:float
  4:fontStyle:FontStyle 5:fontWeight:int
FontStyle enum 0:NORMAL 1:ITALIC
FontName struct 1:family:string 2:style:string 3:postscript:string
Glyph message 1:commandsBlob:uint 2:position:Vector 3:styleID:uint 4:fontSize:float
  5:firstCharacter:uint 6:advance:float 9:rotation:float
Baseline message 1:position:Vector 2:width:float 3:lineY:float
  4:lineHeight:float 7:lineAscent:float 5:firstCharacter:uint
  6:endCharacter:uint
TextData message 1:characters:string 2:characterStyleIDs:uint*
  3:styleOverrideTable:NodeChange* 12:lines:TextLineData*
  4:layoutSize:Vector 5:baselines:Baseline* 6:glyphs:Glyph*
  9:fontMetaData:FontMetaData* 13:truncationStartIndex:int
  14:truncatedHeight:float 15:logicalIndexToCharacterOffsetMap:float*
  19:derivedLines:DerivedTextLineData*
TextLineData message 1:lineType:LineType 10:styleId:int 2:indentationLevel:int
  9:sourceDirectionality:SourceDirectionality 3:directionality:Directionality
  7:listStartOffset:int 8:isFirstLineOfList:bool
SourceDirectionality enum 0:AUTO 1:LTR
LineType enum 0:PLAIN
TextAlignVertical enum 0:TOP 1:CENTER 2:BOTTOM
TextAlignHorizontal enum 0:LEFT 1:CENTER 2:RIGHT 3:JUSTIFIED
NodeType enum 0:NONE 1:DOCUMENT 2:CANVAS 4:FRAME 6:VECTOR 9:ELLIPSE
  12:ROUNDED_RECTANGLE 13:TEXT 28:VARIABLE 31:VARIABLE_SET
ParentIndex struct 1:guid:GUID 2:position:string
NodePhase enum 0:CREATED
MessageType enum 1:NODE_CHANGES
`
export const schema = parseSchema(source)
// Weights that Google Fonts has and Figma does not, as hundreds.
export const thinStyles: Record<string, string> = {
  'Noto Sans JP': '268',
  'Open Sans': '5',
  Arimo: '56',
  'JetBrains Mono': '6',
  'Noto Sans KR': '268',
  'Noto Sans TC': '268',
  Fraunces: '258',
  'Space Grotesk': '6',
  'Noto Serif JP': '8',
  Caveat: '56',
  Assistant: '5',
  Sora: '5',
  Cinzel: '568',
  'Noto Sans SC': '268',
  'Merriweather Sans': '56',
  Domine: '56',
  'Noto Serif SC': '8',
  'Noto Serif KR': '8',
  Antonio: '25',
  'Noto Serif TC': '8',
  Martel: '269',
  'Noto Sans HK': '268',
  Alegreya: '6',
  Lemonada: '5',
  'Abhaya Libre': '568',
  Cuprum: '56',
  'Reddit Sans': '29',
  UnifrakturMaguntia: '4',
  Castoro: '567',
  'Nova Square': '4',
  Kufam: '8',
  'Ibarra Real Nova': '5',
  Recursive: '3456789',
  Tiny5: '12356789',
  'Noto Serif HK': '8',
  Megrim: '4',
  'Reddit Sans Condensed': '29',
  'Red Rose': '56',
  'Nova Round': '4',
  Vibur: '4',
  Varta: '5',
  'Vesper Libre': '9',
  'Nova Flat': '4',
  'Cascadia Code': '5',
  'Nova Slim': '4',
  'Cascadia Mono': '5',
  'Noto Sans Javanese': '56',
  Sixtyfour: '4',
  Tuffy: '4',
  'Nova Cut': '4',
  Sansation: '3',
  Workbench: '4',
  'Nova Oval': '4',
  'Agu Display': '4',
  'Reddit Mono': '29',
  'Noto Sans New Tai Lue': '6',
  'League Script': '4',
  Kablammo: '4',
}
