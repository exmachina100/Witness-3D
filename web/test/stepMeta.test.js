import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hexOf, stepParts, stepString } from '../src/stepMeta.js';

// A small assembly file as CAD programs write it: two products, one solid each, one coloured by
// its solid and one by its faces.
const FILE = `ISO-10303-21;
HEADER;
ENDSEC;
DATA;
#1 = PRODUCT('P1','base plate','',(#90));
#2 = PRODUCT_DEFINITION_FORMATION('','',#1);
#3 = PRODUCT_DEFINITION('design','',#2,#91);
#4 = PRODUCT_DEFINITION_SHAPE('','',#3);
#5 = SHAPE_DEFINITION_REPRESENTATION(#4,#6);
#6 = SHAPE_REPRESENTATION('',(#92),#93);
#7 = SHAPE_REPRESENTATION_RELATIONSHIP('','',#6,#8);
#8 = ADVANCED_BREP_SHAPE_REPRESENTATION('',(#92,#10),#93);
#10 = MANIFOLD_SOLID_BREP('',#11);
#11 = CLOSED_SHELL('',(#12,#13));
#21 = PRODUCT('pin, ''A''','','',(#90));
#22 = PRODUCT_DEFINITION_FORMATION('','',#21);
#23 = PRODUCT_DEFINITION('design','',#22,#91);
#24 = PRODUCT_DEFINITION_SHAPE('','',#23);
#25 = SHAPE_DEFINITION_REPRESENTATION(#24,#28);
#28 = ADVANCED_BREP_SHAPE_REPRESENTATION('',(#30),#93);
#30 = MANIFOLD_SOLID_BREP('',#31);
#31 = CLOSED_SHELL('',(#32,#33,#34));
#40 = STYLED_ITEM('color',(#41),#10);
#41 = PRESENTATION_STYLE_ASSIGNMENT((#42));
#42 = SURFACE_STYLE_USAGE(.BOTH.,#43);
#43 = SURFACE_SIDE_STYLE('',(#44));
#44 = SURFACE_STYLE_FILL_AREA(#45);
#45 = FILL_AREA_STYLE('',(#46));
#46 = FILL_AREA_STYLE_COLOUR('',#47);
#47 = COLOUR_RGB('',1.,0.5,0.E+000);
#50 = STYLED_ITEM('',(#51),#32);
#51 = PRESENTATION_STYLE_ASSIGNMENT((#52));
#52 = SURFACE_STYLE_USAGE(.BOTH.,#53);
#53 = SURFACE_SIDE_STYLE('',(#54));
#54 = SURFACE_STYLE_FILL_AREA(#55);
#55 = FILL_AREA_STYLE('',(#56));
#56 = FILL_AREA_STYLE_COLOUR('',#57);
#57 = DRAUGHTING_PRE_DEFINED_COLOUR('blue');
#60 = STYLED_ITEM('',(#51),#33);
ENDSEC;
END-ISO-10303-21;`;

test('each solid gets its product name and its colour', () => {
    assert.deepEqual(stepParts(FILE), [
        { entity: 10, name: 'base plate', color: [1, 0.5, 0] },
        { entity: 30, name: "pin, 'A'", color: [0, 0, 1] },
    ]);
});

test('a file with no names or colours gives none', () => {
    assert.deepEqual(stepParts("DATA;\n#5 = MANIFOLD_SOLID_BREP('',#6);\nENDSEC;"), [{ entity: 5, name: '', color: null }]);
    assert.deepEqual(stepParts('not a step file'), []);
});

test('strings and colours read as text and hex', () => {
    assert.equal(stepString("'\\X2\\00E9\\X0\\crou'"), 'écrou');
    assert.equal(stepString('#12'), null);
    assert.equal(hexOf([1, 0.5, 0]), '#ff8000');
});
